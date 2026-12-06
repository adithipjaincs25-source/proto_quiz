import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema/index.js';

export type DbClient = NodePgDatabase<typeof schema>;

export interface DbConnection {
  pool: Pool;
  db: DbClient;
}

export function createDbConnection(databaseUrl: string, maxConnections = 20): DbConnection {
  const pool = new Pool({
    connectionString: databaseUrl,
    max: maxConnections,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
    statement_timeout: 10_000,
  });

  const db = drizzle(pool, { schema });
  return { pool, db };
}

export async function checkDbHealth(pool: Pool, timeoutMs = 2_000): Promise<boolean> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    await Promise.race([
      pool.query('SELECT 1'),
      new Promise<never>((_, reject) => {
        controller.signal.addEventListener('abort', () => reject(new Error('DB health check timeout')));
      }),
    ]);
    return true;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}
