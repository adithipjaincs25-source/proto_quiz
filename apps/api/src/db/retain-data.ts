import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { eq } from 'drizzle-orm';
import { loadEnv } from '@/config/env.js';
import { createDbConnection } from '@/db/index.js';
import { sessions, users } from '@/db/schema/index.js';

export async function anonymizeParticipantPii(databaseUrl: string): Promise<number> {
  const { pool, db } = createDbConnection(databaseUrl, 2);
  try {
    return await db.transaction(async (tx) => {
      await tx.delete(sessions);
      const participants = await tx
        .select({ id: users.id })
        .from(users)
        .where(eq(users.role, 'participant'));

      for (const p of participants) {
        await tx
          .update(users)
          .set({
            email: `anonymized-${p.id}@redacted.local`,
            displayName: `Participant ${p.id.slice(0, 6)}`,
            rollNo: null,
            isActive: false,
          })
          .where(eq(users.id, p.id));
      }
      return participants.length;
    });
  } finally {
    await pool.end();
  }
}

const isDirectExecution =
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectExecution) {
  const env = loadEnv();
  anonymizeParticipantPii(env.DATABASE_URL)
    .then((count) => {
      process.stdout.write(`Anonymized PII for ${count} participants.\n`);
      process.exit(0);
    })
    .catch((err: unknown) => {
      process.stderr.write(`Retention purge failed: ${String(err)}\n`);
      process.exit(1);
    });
}
