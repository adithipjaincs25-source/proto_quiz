import path from 'node:path';
import { fileURLToPath } from 'node:url';
import argon2 from 'argon2';
import { eq } from 'drizzle-orm';
import { loadEnv } from '@/config/env.js';
import { createDbConnection } from '@/db/index.js';
import { users } from '@/db/schema/index.js';

export async function seedBootstrapAdmin(params: {
  databaseUrl: string;
  email: string;
  password: string;
}): Promise<{ created: boolean; email: string }> {
  const { pool, db } = createDbConnection(params.databaseUrl, 2);
  try {
    const existing = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, params.email))
      .limit(1);

    if (existing.length > 0) {
      return { created: false, email: params.email };
    }

    const passwordHash = await argon2.hash(params.password, {
      type: argon2.argon2id,
      memoryCost: 65536,
      timeCost: 3,
      parallelism: 1,
    });

    await db
      .insert(users)
      .values({
        email: params.email,
        displayName: 'Mission Admin',
        passwordHash,
        role: 'admin',
        mustChangePassword: true,
        isActive: true,
      })
      .onConflictDoNothing({ target: users.email });

    return { created: true, email: params.email };
  } finally {
    await pool.end();
  }
}

const isDirectExecution =
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectExecution) {
  const env = loadEnv();
  seedBootstrapAdmin({
    databaseUrl: env.DATABASE_URL,
    email: env.ADMIN_BOOTSTRAP_EMAIL,
    password: env.ADMIN_BOOTSTRAP_PASSWORD,
  })
    .then((result) => {
      if (result.created) {
        process.stdout.write(`Bootstrap admin created (${result.email}); password change required on first login.\n`);
      } else {
        process.stdout.write(`Bootstrap admin already exists (${result.email}); skipping.\n`);
      }
      process.exit(0);
    })
    .catch((err: unknown) => {
      const message = err instanceof Error ? err.message : String(err);
      process.stderr.write(`Admin seed failed: ${message}\n`);
      process.exit(1);
    });
}
