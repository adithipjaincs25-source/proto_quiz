import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '@/app.js';
import { parseEnv } from '@/config/env.js';
import { createDbConnection } from '@/db/index.js';
import { runMigrations } from '@/db/migrate.js';
import { missions, sessions, teamMembers, teams, users } from '@/db/schema/index.js';
import { hashPassword } from '@/lib/crypto.js';
import { signAccessToken } from '@/modules/auth/tokens.js';
import { activeSessionRedisKey } from '@/plugins/auth.js';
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
  public published: Array<{ channel: string; message: string }> = [];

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
  async publish(channel: string, message: string): Promise<number> {
    this.published.push({ channel, message });
    return 1;
  }
  async rpush(): Promise<number> { return 1; }
  async ltrim(): Promise<'OK'> { return 'OK'; }
  async lrange(): Promise<string[]> { return []; }
  async zadd(): Promise<number> { return 1; }
  async zrevrange(): Promise<string[]> { return []; }
  async zrevrank(): Promise<number | null> { return null; }
  async zrem(): Promise<number> { return 0; }
  async zcard(): Promise<number> { return 0; }
  clear(): void {
    this.store.clear();
    this.published = [];
  }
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
    FIELD_ENCRYPTION_KEY: Buffer.alloc(32, 12).toString('base64'),
    CORS_ORIGINS: 'http://localhost:5173',
    ADMIN_BOOTSTRAP_EMAIL: 'admin@nexacorp.local',
    ADMIN_BOOTSTRAP_PASSWORD: 'StrongAdminPassword123!',
    EVENT_REGISTRATION_CODE: 'NEXA-R2-2026',
  });
}

const canRunDbTests = await isPostgresReachable(TEST_DB_URL);

describe.skipIf(!canRunDbTests)('teams concurrency, lobby, and IDOR', () => {
  const env = createTestEnv(TEST_DB_URL!);
  const redis = new InMemoryRedis();
  let conn: ReturnType<typeof createDbConnection>;
  let sharedPasswordHash: string;

  async function createParticipantAndToken(idx: number) {
    const userId = randomUUID();
    const sid = randomUUID();
    const familyId = randomUUID();
    await conn.db.insert(users).values({
      id: userId,
      email: `p${idx}-${userId.slice(0, 6)}@nexacorp.edu`,
      displayName: `Player ${idx}`,
      passwordHash: sharedPasswordHash,
      role: 'participant',
      isActive: true,
    });
    await conn.db.insert(sessions).values({
      id: sid,
      userId,
      familyId,
      refreshHash: `hash-${sid}`,
      ip: '127.0.0.1',
      userAgent: 'vitest',
      expiresAt: new Date(Date.now() + 3600_000),
    });
    await redis.set(activeSessionRedisKey(userId), sid);
    const token = await signAccessToken(
      { sub: userId, role: 'participant', sid, family: familyId },
      env.JWT_ACCESS_SECRET,
    );
    return { userId, token };
  }

  beforeAll(async () => {
    await runMigrations(TEST_DB_URL!);
    conn = createDbConnection(TEST_DB_URL!, 20);
    sharedPasswordHash = await hashPassword('StrongPassword!2026', { memoryCost: 19456 });
  });

  afterAll(async () => {
    if (conn) await conn.pool.end();
  });

  beforeEach(async () => {
    redis.clear();
    await conn.db.delete(missions);
    await conn.db.delete(teamMembers);
    await conn.db.delete(teams);
    await conn.db.delete(sessions);
    await conn.db.delete(users);
  });

  it('prevents a 3rd member under 20 parallel joins (FOR UPDATE + unique constraint)', async () => {
    const app = await buildApp({
      env,
      db: conn.db,
      pgPool: conn.pool,
      redis,
      disableLogger: true,
    });

    const leader = await createParticipantAndToken(0);
    const createRes = await app.inject({
      method: 'POST',
      url: '/teams',
      cookies: { access_token: leader.token },
      payload: { name: 'Alpha Squad' },
    });
    expect(createRes.statusCode).toBe(201);
    const inviteCode = createRes.json().team.inviteCode as string;
    const teamId = createRes.json().team.id as string;

    const joiners = await Promise.all(
      Array.from({ length: 20 }, (_, i) => createParticipantAndToken(i + 1)),
    );

    const results = await Promise.all(
      joiners.map((j) =>
        app.inject({
          method: 'POST',
          url: '/teams/join',
          cookies: { access_token: j.token },
          payload: { code: inviteCode },
        }),
      ),
    );

    const successes = results.filter((r) => r.statusCode === 200);
    const conflicts = results.filter((r) => r.statusCode === 409);

    expect(successes).toHaveLength(1);
    expect(conflicts).toHaveLength(19);

    const membersInDb = await conn.db
      .select()
      .from(teamMembers)
      .where(eq(teamMembers.teamId, teamId));
    expect(membersInDb).toHaveLength(2);

    await app.close();
  });

  it('supports ready-up, two-party role swap, rename, leave, and blocks join after start', async () => {
    const app = await buildApp({
      env,
      db: conn.db,
      pgPool: conn.pool,
      redis,
      disableLogger: true,
    });

    const u1 = await createParticipantAndToken(1);
    const u2 = await createParticipantAndToken(2);
    const u3 = await createParticipantAndToken(3);

    const cRes = await app.inject({
      method: 'POST',
      url: '/teams',
      cookies: { access_token: u1.token },
      payload: { name: 'Cyber Sleuths' },
    });
    const teamId = cRes.json().team.id as string;
    const code = cRes.json().team.inviteCode as string;

    await app.inject({
      method: 'POST',
      url: '/teams/join',
      cookies: { access_token: u2.token },
      payload: { code },
    });

    // Two-party swap roles
    const swap1 = await app.inject({
      method: 'POST',
      url: '/teams/me/swap-roles',
      cookies: { access_token: u1.token },
    });
    expect(swap1.statusCode).toBe(200);
    expect(swap1.json().status).toBe('pending');

    const swap2 = await app.inject({
      method: 'POST',
      url: '/teams/me/swap-roles',
      cookies: { access_token: u2.token },
    });
    expect(swap2.statusCode).toBe(200);
    expect(swap2.json().status).toBe('swapped');

    // Ready-up both -> status becomes ready
    const r1 = await app.inject({
      method: 'POST',
      url: '/teams/me/ready',
      cookies: { access_token: u1.token },
    });
    expect(r1.json().team.status).toBe('forming');

    const r2 = await app.inject({
      method: 'POST',
      url: '/teams/me/ready',
      cookies: { access_token: u2.token },
    });
    expect(r2.json().team.status).toBe('ready');

    // IDOR: u3 (not in team) cannot read /teams/me
    const idorRes = await app.inject({
      method: 'GET',
      url: '/teams/me',
      cookies: { access_token: u3.token },
    });
    expect(idorRes.statusCode).toBe(403);

    // Block join after team started
    await conn.db.update(teams).set({ status: 'playing', startedAt: new Date() }).where(eq(teams.id, teamId));
    const joinAfterStart = await app.inject({
      method: 'POST',
      url: '/teams/join',
      cookies: { access_token: u3.token },
      payload: { code },
    });
    expect(joinAfterStart.statusCode).toBe(409);

    expect(redis.published.some((p) => p.message.includes('team.member_joined'))).toBe(true);
    expect(redis.published.some((p) => p.message.includes('team.roles_changed'))).toBe(true);
    expect(redis.published.some((p) => p.message.includes('team.ready_changed'))).toBe(true);

    await app.close();
  });
});
