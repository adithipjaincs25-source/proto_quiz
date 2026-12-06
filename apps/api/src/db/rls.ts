import { sql } from 'drizzle-orm';
import type { DbClient } from '@/db/index.js';

export type TxClient = Parameters<Parameters<DbClient['transaction']>[0]>[0];

/**
 * Executes a callback inside a PostgreSQL transaction with `app.team_id` set locally
 * so Row-Level Security policies on team-scoped tables enforce tenant isolation.
 */
export async function withTeamRls<T>(
  db: DbClient,
  teamId: string,
  fn: (tx: TxClient) => Promise<T>,
): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`SELECT set_config('app.team_id', ${teamId}, true)`);
    return fn(tx);
  });
}
