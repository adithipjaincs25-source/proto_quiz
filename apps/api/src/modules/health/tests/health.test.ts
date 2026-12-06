import type { Pool } from 'pg';
import { describe, expect, it } from 'vitest';
import { buildApp } from '@/app.js';
import { parseEnv } from '@/config/env.js';
import type { RedisLike } from '@/plugins/redis.js';

function mockRedis(pingFn: () => Promise<string>): RedisLike {
  return {
    ping: pingFn,
    quit: async () => 'OK',
    get: async () => null,
    set: async () => 'OK',
    del: async () => 0,
    incr: async () => 1,
    expire: async () => 1,
    ttl: async () => -1,
    publish: async () => 1,
    rpush: async () => 1,
    ltrim: async () => 'OK' as const,
    lrange: async () => [],
    zadd: async () => 1,
    zrevrange: async () => [],
    zrevrank: async () => null,
    zrem: async () => 0,
    zcard: async () => 0,
  };
}

function createTestEnv() {
  return parseEnv({
    NODE_ENV: 'test',
    PORT: '3000',
    LOG_LEVEL: 'silent',
    DATABASE_URL: 'postgresql://nexacorp:password@localhost:5432/nexacorp',
    REDIS_URL: 'redis://localhost:6379',
    JWT_ACCESS_SECRET: 'a'.repeat(32),
    JWT_REFRESH_SECRET: 'b'.repeat(32),
    COOKIE_SECRET: 'c'.repeat(32),
    ANSWER_HMAC_PEPPER: 'd'.repeat(32),
    ASSET_SIGNING_SECRET: 'e'.repeat(32),
    FIELD_ENCRYPTION_KEY: Buffer.alloc(32, 9).toString('base64'),
    CORS_ORIGINS: 'http://localhost:5173',
    ADMIN_BOOTSTRAP_EMAIL: 'admin@nexacorp.local',
    ADMIN_BOOTSTRAP_PASSWORD: 'StrongAdminPassword123!',
    EVENT_REGISTRATION_CODE: 'NEXA-2026',
  });
}

describe('health & readiness endpoints', () => {
  it('GET /healthz returns 200 ok', async () => {
    const app = await buildApp({
      env: createTestEnv(),
      pgPool: { query: async () => ({ rows: [] }), end: async () => undefined } as unknown as Pool,
      db: {} as never,
      redis: mockRedis(async () => 'PONG'),
      disableLogger: true,
    });

    const res = await app.inject({ method: 'GET', url: '/healthz' });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.status).toBe('ok');
    expect(typeof body.uptimeSeconds).toBe('number');
    await app.close();
  });

  it('GET /readyz returns 200 when Postgres and Redis are healthy', async () => {
    const app = await buildApp({
      env: createTestEnv(),
      pgPool: { query: async () => ({ rows: [{ '?column?': 1 }] }), end: async () => undefined } as unknown as Pool,
      db: {} as never,
      redis: mockRedis(async () => 'PONG'),
      disableLogger: true,
    });

    const res = await app.inject({ method: 'GET', url: '/readyz' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({
      status: 'ready',
      checks: { postgres: 'ok', redis: 'ok' },
    });
    await app.close();
  });

  it('GET /readyz returns 503 when Postgres is down', async () => {
    const app = await buildApp({
      env: createTestEnv(),
      pgPool: { query: async () => { throw new Error('ECONNREFUSED'); }, end: async () => undefined } as unknown as Pool,
      db: {} as never,
      redis: mockRedis(async () => 'PONG'),
      disableLogger: true,
    });

    const res = await app.inject({ method: 'GET', url: '/readyz' });
    expect(res.statusCode).toBe(503);
    expect(res.json()).toMatchObject({
      status: 'not_ready',
      checks: { postgres: 'down', redis: 'ok' },
    });
    await app.close();
  });

  it('GET /readyz returns 503 when Redis is down', async () => {
    const app = await buildApp({
      env: createTestEnv(),
      pgPool: { query: async () => ({ rows: [{ '?column?': 1 }] }), end: async () => undefined } as unknown as Pool,
      db: {} as never,
      redis: mockRedis(async () => { throw new Error('ECONNREFUSED'); }),
      disableLogger: true,
    });

    const res = await app.inject({ method: 'GET', url: '/readyz' });
    expect(res.statusCode).toBe(503);
    expect(res.json()).toMatchObject({
      status: 'not_ready',
      checks: { postgres: 'ok', redis: 'down' },
    });
    await app.close();
  });
});
