import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { loadEnv } from '@/config/env.js';
import { createDbConnection } from '@/db/index.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_MIGRATIONS_FOLDER = path.resolve(__dirname, 'migrations');

export async function runMigrations(
  databaseUrl: string,
  migrationsFolder = DEFAULT_MIGRATIONS_FOLDER,
): Promise<void> {
  const { pool, db } = createDbConnection(databaseUrl, 2);
  try {
    await migrate(db, { migrationsFolder });
  } finally {
    await pool.end();
  }
}

const isDirectExecution =
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectExecution) {
  const env = loadEnv();
  runMigrations(env.DATABASE_URL)
    .then(() => {
      process.stdout.write('Database migrations applied successfully.\n');
      process.exit(0);
    })
    .catch((err: unknown) => {
      const message = err instanceof Error ? err.message : String(err);
      process.stderr.write(`Migration failed: ${message}\n`);
      process.exit(1);
    });
}
