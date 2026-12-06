import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '@/app.js';
import { parseEnv } from '@/config/env.js';
import { createDbConnection } from '@/db/index.js';
import { runMigrations } from '@/db/migrate.js';
import { sessions, teamMembers, teams, users } from '@/db/schema/index.js';
import { hashPassword } from '@/lib/crypto.js';
import { sanitizeCsvCell, serializeCsv } from '@/lib/csv.js';
import { signAccessToken } from '@/modules/auth/tokens.js';
import { activeSessionRedisKey, type UserRole } from '@/plugins/auth.js';
import type { RedisLike } from '@/plugins/redis.js';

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

class InMemoryRedis implements RedisLike {
  private store = new Map<string, string>();
  async ping(): Promise<string> { return 'PONG'; }
  async quit(): Promise<'OK'> { return 'OK'; }
  async get(key: string): Promise<string | null> { return this.store.get(key) ?? null; }
  async set(key: string, value: string): Promise<'OK'> {
    this.store.set(key, value);
    return 'OK';
  }
  async del(...keys: string[]): Promise<number> {
    let c = 0;
    for (const k of keys) if (this.store.delete(k)) c++;
    return c;
  }
  async incr(key: string): Promise<number> {
    const next = Number(this.store.get(key) ?? '0') + 1;
    this.store.set(key, String(next));
    return next;
  }
  async expire(): Promise<number> { return 1; }
  async ttl(): Promise<number> { return 60; }
  async publish(): Promise<number> { return 1; }
  async rpush(): Promise<number> { return 1; }
  async ltrim(): Promise<'OK'> { return 'OK'; }
  async lrange(): Promise<string[]> { return []; }
  async zadd(): Promise<number> { return 1; }
  async zrevrange(): Promise<string[]> { return []; }
  async zrevrank(): Promise<number | null> { return null; }
  async zrem(): Promise<number> { return 0; }
  async zcard(): Promise<number> { return 0; }
  clear(): void { this.store.clear(); }
}

function createTestEnv(dbUrl: string) {
  return parseEnv({
    NODE_ENV: 'test',
    PORT: '3000',
    LOG_LEVEL: 'silent',
    DATABASE_URL: dbUrl,
    REDIS_URL: 'redis://localhost:6379',
    JWT_ACCESS_SECRET: 'a'.repeat(32),
    JWT_REFRESH_SECRET: 'b'.repeat(32),
    COOKIE_SECRET: 'c'.repeat(32),
    ANSWER_HMAC_PEPPER: 'd'.repeat(32),
    ASSET_SIGNING_SECRET: 'e'.repeat(32),
    FIELD_ENCRYPTION_KEY: Buffer.alloc(32, 13).toString('base64'),
    CORS_ORIGINS: 'http://localhost:5173',
    ADMIN_BOOTSTRAP_EMAIL: 'admin@nexacorp.local',
    ADMIN_BOOTSTRAP_PASSWORD: 'StrongAdminPassword123!',
    EVENT_REGISTRATION_CODE: 'NEXA-R2-2026',
  });
}

describe('CSV formula injection sanitization', () => {
  it('prefixes = + - @ tab and CR with a single quote', () => {
    expect(sanitizeCsvCell('=1+1')).toBe(`'=1+1`);
    expect(sanitizeCsvCell('=CMD("calc")')).toBe(`"'=CMD(""calc"")"`);
    expect(sanitizeCsvCell('+1+1')).toBe(`'+1+1`);
    expect(sanitizeCsvCell('-1+1')).toBe(`'-1+1`);
    expect(sanitizeCsvCell('@SUM(A1:A2)')).toBe(`'@SUM(A1:A2)`);
    expect(sanitizeCsvCell('normal_name')).toBe('normal_name');

    const csv = serializeCsv(['name'], [['=HYPERLINK("http://evil")']]);
    expect(csv).toContain(`"'=HYPERLINK(""http://evil"")"`);
  });
});

const canRunDbTests = await isPostgresReachable(TEST_DB_URL);

describe.skipIf(!canRunDbTests)('admin CSV import atomicity & judge read-only RBAC', () => {
  const env = createTestEnv(TEST_DB_URL!);
  const redis = new InMemoryRedis();
  let conn: ReturnType<typeof createDbConnection>;
  let pwHash: string;

  async function createUserWithRole(role: UserRole, totpEnabled: boolean) {
    const id = randomUUID();
    const sid = randomUUID();
    const familyId = randomUUID();
    await conn.db.insert(users).values({
      id,
      email: `${role}-${id.slice(0, 6)}@nexacorp.edu`,
      displayName: `${role} user`,
      passwordHash: pwHash,
      role,
      totpEnabled,
      isActive: true,
    });
    await conn.db.insert(sessions).values({
      id: sid,
      userId: id,
      familyId,
      refreshHash: `h-${sid}`,
      ip: '127.0.0.1',
      userAgent: 'vitest',
      expiresAt: new Date(Date.now() + 3600_000),
    });
    await redis.set(activeSessionRedisKey(id), sid);
    const token = await signAccessToken(
      { sub: id, role, sid, family: familyId },
      env.JWT_ACCESS_SECRET,
    );
    return { id, token };
  }

  beforeAll(async () => {
    await runMigrations(TEST_DB_URL!);
    conn = createDbConnection(TEST_DB_URL!, 10);
    pwHash = await hashPassword('StrongPassword!2026', { memoryCost: 19456 });
  });

  afterAll(async () => {
    if (conn) await conn.pool.end();
  });

  beforeEach(async () => {
    redis.clear();
    await conn.db.delete(teamMembers);
    await conn.db.delete(teams);
    await conn.db.delete(sessions);
    await conn.db.delete(users);
  });

  it('imports CSV atomically (all-or-nothing) and sanitizes exported credentials', async () => {
    const app = await buildApp({
      env,
      db: conn.db,
      pgPool: conn.pool,
      redis,
      disableLogger: true,
    });

    const org = await createUserWithRole('organizer', true);

    // Bad CSV (row 3 has invalid email) -> commit must fail and insert 0 rows
    const badCsv = [
      'email,display_name,roll_no,role',
      'good1@nexacorp.edu,Good One,22CS101,participant',
      'not-an-email,Bad Row,22CS102,participant',
    ].join('\n');

    const dryBad = await app.inject({
      method: 'POST',
      url: '/admin/import/users?dry_run=true',
      cookies: { access_token: org.token },
      payload: { csv: badCsv },
    });
    expect(dryBad.statusCode).toBe(200);
    expect(dryBad.json().valid).toBe(false);
    expect(dryBad.json().errors).toHaveLength(1);

    const commitBad = await app.inject({
      method: 'POST',
      url: '/admin/import/users?dry_run=false',
      cookies: { access_token: org.token },
      payload: { csv: badCsv },
    });
    expect(commitBad.statusCode).toBe(400);

    // Confirm Good One was NOT inserted (atomic rollback)
    const usersAfterFail = await conn.db.select().from(users);
    expect(usersAfterFail).toHaveLength(1); // Only the organizer

    // Valid CSV with formula-injection display_name
    const goodCsv = [
      'email,display_name,roll_no,role',
      's1@nexacorp.edu,=HACK(),22CS101,participant',
      's2@nexacorp.edu,Normal Student,22CS102,participant',
    ].join('\n');

    const commitGood = await app.inject({
      method: 'POST',
      url: '/admin/import/users?dry_run=false',
      cookies: { access_token: org.token },
      payload: { csv: goodCsv },
    });
    expect(commitGood.statusCode).toBe(200);
    expect(commitGood.json().createdCount).toBe(2);
    expect(commitGood.json().credentialsCsv).toContain(`'=HACK()`);

    // Judge can read /admin/users and /admin/teams, but cannot mutate
    const judge = await createUserWithRole('judge', false);
    const judgeUsers = await app.inject({
      method: 'GET',
      url: '/admin/users',
      cookies: { access_token: judge.token },
    });
    expect(judgeUsers.statusCode).toBe(200);
    expect(judgeUsers.json().total).toBe(4);

    const judgeMutate = await app.inject({
      method: 'POST',
      url: '/admin/import/users?dry_run=true',
      cookies: { access_token: judge.token },
      payload: { csv: goodCsv },
    });
    expect(judgeMutate.statusCode).toBe(403);

    await app.close();
  });
});
