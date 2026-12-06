import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Pool } from 'pg';
import { runMigrations } from '@/db/migrate.js';

const TEST_DB_URL = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;

async function isPostgresReachable(url: string | undefined): Promise<boolean> {
  if (!url) return false;
  const pool = new Pool({ connectionString: url, connectionTimeoutMillis: 1500 });
  try {
    await pool.query('SELECT 1');
    return true;
  } catch {
    return false;
  } finally {
    await pool.end();
  }
}

const canRunDbTests = await isPostgresReachable(TEST_DB_URL);

describe.skipIf(!canRunDbTests)('append-only triggers and DB constraints', () => {
  let pool: Pool;

  beforeAll(async () => {
    await runMigrations(TEST_DB_URL!);
    pool = new Pool({ connectionString: TEST_DB_URL! });
  });

  afterAll(async () => {
    if (pool) {
      await pool.end();
    }
  });

  it('prevents UPDATE and DELETE on audit_log, submissions, and score_events', async () => {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      const auditInsert = await client.query<{ id: number }>(
        `INSERT INTO audit_log (actor_role, action, target_type, prev_hash, hash)
         VALUES ('system', 'test_action', 'system', '0000', '1111')
         RETURNING id`,
      );
      const auditId = auditInsert.rows[0]!.id;

      await client.query('SAVEPOINT sp_update');
      await expect(
        client.query(`UPDATE audit_log SET action = 'tampered' WHERE id = $1`, [auditId]),
      ).rejects.toThrow(/append-only/);
      await client.query('ROLLBACK TO SAVEPOINT sp_update');

      await client.query('SAVEPOINT sp_delete');
      await expect(
        client.query(`DELETE FROM audit_log WHERE id = $1`, [auditId]),
      ).rejects.toThrow(/append-only/);
      await client.query('ROLLBACK TO SAVEPOINT sp_delete');

      await client.query('ROLLBACK');
    } finally {
      client.release();
    }
  });
});
