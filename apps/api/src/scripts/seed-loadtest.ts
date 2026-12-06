import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { eq, like } from 'drizzle-orm';
import { loadEnv } from '@/config/env.js';
import { createDbConnection } from '@/db/index.js';
import { missions, stages, teamMembers, teams, users } from '@/db/schema/index.js';
import { hmacExactAnswer } from '@/lib/answers.js';
import { hashPassword } from '@/lib/crypto.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '../../../..');

export const REHEARSAL_MISSION_NAME = '[REHEARSAL] Loadtest Mission';

async function main() {
  const env = loadEnv();
  const hasFlag = process.argv.includes('--i-know-this-is-a-rehearsal');

  if (env.NODE_ENV === 'production' && !hasFlag) {
    process.stderr.write(
      'Refusing to run seed:loadtest in NODE_ENV=production without --i-know-this-is-a-rehearsal.\n',
    );
    process.exit(1);
  }

  const { pool, db } = createDbConnection(env.DATABASE_URL, 10);
  try {
    const existing = await db
      .select({ id: missions.id })
      .from(missions)
      .where(eq(missions.name, REHEARSAL_MISSION_NAME))
      .limit(1);

    let missionId: string;
    if (existing.length > 0) {
      missionId = existing[0]!.id;
    } else {
      const [m] = await db
        .insert(missions)
        .values({
          name: REHEARSAL_MISSION_NAME,
          status: 'live',
          durationSeconds: 2700,
          startedAt: new Date(),
          endsAt: new Date(Date.now() + 2700 * 1000),
          exitCodeHmac: hmacExactAnswer('REHEARSAL_EXIT', env.ANSWER_HMAC_PEPPER),
        })
        .returning({ id: missions.id });
      missionId = m!.id;

      await db.insert(stages).values(
        [1, 2, 3, 4, 5].map((pos) => ({
          missionId,
          position: pos,
          title: `Rehearsal Stage ${pos}`,
          objective: `Rehearsal objective for stage ${pos}`,
          points: 200,
          timeBudgetSeconds: 480,
          unlockRequiresPrevious: pos > 1,
        })),
      );
    }

    const passwordPlain = 'RehearsalLoadPass123!';
    const passwordHash = await hashPassword(passwordPlain);

    // Clear previous loadtest users if re-run
    await db.delete(teams).where(like(teams.name, 'LT-TEAM-%'));
    await db.delete(users).where(like(users.email, 'loadtest_%@nexacorp.rehearsal'));

    const createdUsers: Array<{ id: string; email: string }> = [];
    for (let i = 1; i <= 500; i += 100) {
      const batch = Array.from({ length: 100 }, (_, offset) => {
        const idx = String(i + offset).padStart(3, '0');
        return {
          email: `loadtest_${idx}@nexacorp.rehearsal`,
          displayName: `Load Agent ${idx}`,
          passwordHash,
          role: 'participant' as const,
          mustChangePassword: false,
          isActive: true,
        };
      });
      const inserted = await db
        .insert(users)
        .values(batch)
        .returning({ id: users.id, email: users.email });
      createdUsers.push(...inserted);
    }

    const creds: Array<{ teamName: string; inviteCode: string; email: string; password: string; role: string }> = [];
    for (let t = 0; t < 250; t++) {
      const teamCode = `LT${String(t + 1).padStart(4, '0')}`;
      const teamName = `LT-TEAM-${String(t + 1).padStart(3, '0')}`;
      const [team] = await db
        .insert(teams)
        .values({
          name: teamName,
          inviteCode: teamCode,
          status: 'playing',
        })
        .returning({ id: teams.id });

      const u1 = createdUsers[t * 2]!;
      const u2 = createdUsers[t * 2 + 1]!;
      await db.insert(teamMembers).values([
        { teamId: team!.id, userId: u1.id, agentRole: 'agent1' },
        { teamId: team!.id, userId: u2.id, agentRole: 'agent2' },
      ]);
      creds.push(
        { teamName, inviteCode: teamCode, email: u1.email, password: passwordPlain, role: 'agent1' },
        { teamName, inviteCode: teamCode, email: u2.email, password: passwordPlain, role: 'agent2' },
      );
    }

    const outPath = path.join(repoRoot, 'load/credentials.json');
    fs.writeFileSync(
      outPath,
      JSON.stringify({ missionId, isRehearsal: true, users: creds }, null, 2),
      'utf8',
    );
    process.stdout.write(
      `Seeded rehearsal mission=${missionId}, 500 users, 250 teams -> load/credentials.json\n`,
    );
  } finally {
    await pool.end();
  }
}

void main();
