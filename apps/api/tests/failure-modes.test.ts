import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '@/app.js';
import { createDbConnection } from '@/db/index.js';
import { missions, users } from '@/db/schema/index.js';
import { seedBootstrapAdmin } from '@/db/seed-admin.js';
import { MAIN_MISSION_NAME, seedRealMission } from '@/db/seed-mission.js';
import { BoundedMemoryRateLimiter } from '@/lib/fallback-limiter.js';

const TEST_DB =
  process.env.TEST_DATABASE_URL ?? 'postgresql://avishjain@localhost:5432/nexacorp_test';

describe('failure modes, fallback limiter, and seed idempotency', () => {
  let conn: ReturnType<typeof createDbConnection>;

  beforeAll(() => {
    conn = createDbConnection(TEST_DB, 2);
  });

  afterAll(async () => {
    await conn.pool.end();
  });

  it('enforces bounded in-memory rate limiting when Redis is unavailable', () => {
    const limiter = new BoundedMemoryRateLimiter(3);
    expect(limiter.consume('ip:1', 2, 60_000, 1000).allowed).toBe(true);
    expect(limiter.consume('ip:1', 2, 60_000, 1001).allowed).toBe(true);
    const blocked = limiter.consume('ip:1', 2, 60_000, 1002);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSeconds).toBeGreaterThan(0);

    // Bounded key cap
    limiter.consume('ip:2', 2, 60_000, 1003);
    limiter.consume('ip:3', 2, 60_000, 1004);
    limiter.consume('ip:4', 2, 60_000, 1005);
    expect(limiter.size()).toBe(3);
  });

  it('returns 503 on /readyz when Redis is unreachable', async () => {
    const app = await buildApp({
      disableLogger: true,
      db: conn.db,
      pgPool: conn.pool,
      redis: {
        ping: async () => {
          throw new Error('ECONNREFUSED');
        },
        quit: async () => 'OK',
        get: async () => null,
        set: async () => 'OK',
        del: async () => 0,
        incr: async () => 1,
        expire: async () => 1,
        ttl: async () => 60,
        publish: async () => 0,
        rpush: async () => 1,
        ltrim: async () => 'OK',
        lrange: async () => [],
        zadd: async () => 1,
        zrevrange: async () => [],
        zrevrank: async () => null,
        zrem: async () => 0,
        zcard: async () => 0,
      },
      env: {
        NODE_ENV: 'test',
        PORT: 0,
        LOG_LEVEL: 'silent',
        DATABASE_URL: TEST_DB,
        REDIS_URL: 'redis://localhost:6379',
        JWT_ACCESS_SECRET: 'a'.repeat(32),
        JWT_REFRESH_SECRET: 'b'.repeat(32),
        COOKIE_SECRET: 'c'.repeat(32),
        ANSWER_HMAC_PEPPER: 'd'.repeat(32),
        ASSET_SIGNING_SECRET: 'e'.repeat(32),
        FIELD_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64'),
        CORS_ORIGINS: ['http://localhost:5173'],
        ADMIN_BOOTSTRAP_EMAIL: 'admin@nexacorp.edu',
        ADMIN_BOOTSTRAP_PASSWORD: 'BootstrapAdminPassword123!',
        EVENT_REGISTRATION_CODE: 'NEXA2026',
        AI_ENABLED: false,
        AI_DAILY_BUDGET_CALLS: 500,
        AI_MODEL: 'claude-sonnet-4-20250514',
        ARGON_CONCURRENCY: 4,
        ARGON_QUEUE_MAX: 600,
        ARGON_MEMORY_COST: 19456,
        ARGON_TIME_COST: 2,
        ARGON_PARALLELISM: 1,
      } as never,
    });

    const res = await app.inject({ method: 'GET', url: '/readyz' });
    expect(res.statusCode).toBe(503);
    await app.close();
  });

  it('runs seedBootstrapAdmin and seedRealMission idempotently without modifying a live mission', async () => {
    const email = 'idempotent-admin@nexacorp.edu';
    const first = await seedBootstrapAdmin({
      databaseUrl: TEST_DB,
      email,
      password: 'BootstrapAdminPassword123!',
    });
    const second = await seedBootstrapAdmin({
      databaseUrl: TEST_DB,
      email,
      password: 'BootstrapAdminPassword123!',
    });
    expect(second.created).toBe(false);
    const matchingUsers = await conn.db.select({ id: users.id }).from(users).where(eq(users.email, email));
    expect(matchingUsers.length).toBe(1);

    const m1 = await seedRealMission(conn.db, 'd'.repeat(32));
    // Mark mission live, then run seedRealMission again -> must preserve status and ID
    await conn.db.update(missions).set({ status: 'live' }).where(eq(missions.id, m1.mainMissionId));
    const m2 = await seedRealMission(conn.db, 'd'.repeat(32));
    expect(m2.mainMissionId).toBe(m1.mainMissionId);

    const [row] = await conn.db
      .select({ status: missions.status })
      .from(missions)
      .where(eq(missions.name, MAIN_MISSION_NAME))
      .limit(1);
    expect(row?.status).toBe('live');
    expect(first.email).toBe(email);
  });
});
