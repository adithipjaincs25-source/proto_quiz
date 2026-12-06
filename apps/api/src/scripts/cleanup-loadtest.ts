import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { eq, like } from 'drizzle-orm';
import { loadEnv } from '@/config/env.js';
import { createDbConnection } from '@/db/index.js';
import { missions, teams, users } from '@/db/schema/index.js';
import { REHEARSAL_MISSION_NAME } from './seed-loadtest.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '../../../..');

async function main() {
  const env = loadEnv();
  const { pool, db } = createDbConnection(env.DATABASE_URL, 2);
  try {
    await db.delete(teams).where(like(teams.name, 'LT-TEAM-%'));
    await db.delete(users).where(like(users.email, 'loadtest_%@nexacorp.rehearsal'));
    await db.delete(missions).where(eq(missions.name, REHEARSAL_MISSION_NAME));

    const credsPath = path.join(repoRoot, 'load/credentials.json');
    if (fs.existsSync(credsPath)) {
      fs.unlinkSync(credsPath);
    }
    process.stdout.write('Cleaned up loadtest mission, 500 users, 250 teams, and load/credentials.json\n');
  } finally {
    await pool.end();
  }
}

void main();
