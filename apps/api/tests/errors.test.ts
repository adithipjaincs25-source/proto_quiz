import type { Pool } from 'pg';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { buildApp } from '@/app.js';
import { parseEnv } from '@/config/env.js';
import { AppError } from '@/lib/errors.js';

function createTestEnv(nodeEnv: 'development' | 'test' | 'production' = 'test') {
  return parseEnv({
    NODE_ENV: nodeEnv,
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

function createMockDeps() {
  const pgPool = {
    query: async () => ({ rows: [{ '?column?': 1 }] }),
    end: async () => undefined,
  } as unknown as Pool;

  const redis = {
    ping: async () => 'PONG',
    quit: async () => 'OK' as const,
  };

  return { pgPool, redis };
}

describe('error format, request-id, and OpenAPI exposure', () => {
  it('returns unified 404 JSON error with x-request-id', async () => {
    const { pgPool, redis } = createMockDeps();
    const app = await buildApp({
      env: createTestEnv('test'),
      pgPool,
      db: {} as never,
      redis,
      disableLogger: true,
    });

    const res = await app.inject({
      method: 'GET',
      url: '/nonexistent-route',
      headers: { 'x-request-id': 'req-test-12345' },
    });

    expect(res.statusCode).toBe(404);
    expect(res.headers['x-request-id']).toBe('req-test-12345');
    expect(res.json()).toEqual({
      error: {
        code: 'NOT_FOUND',
        message: 'Route GET /nonexistent-route not found',
        requestId: 'req-test-12345',
      },
    });

    await app.close();
  });

  it('maps Zod validation errors to 400 VALIDATION_ERROR without stack trace', async () => {
    const { pgPool, redis } = createMockDeps();
    const app = await buildApp({
      env: createTestEnv('test'),
      pgPool,
      db: {} as never,
      redis,
      disableLogger: true,
    });

    app.withTypeProvider<ZodTypeProvider>().post(
      '/test-validate',
      {
        config: { authPolicy: { auth: 'public' }, rawStream: true },
        schema: {
          body: z.object({ email: z.string().email() }),
        },
      },
      async () => ({ ok: true }),
    );

    const res = await app.inject({
      method: 'POST',
      url: '/test-validate',
      payload: { email: 'not-an-email' },
    });

    expect(res.statusCode).toBe(400);
    const body = res.json();
    expect(body.error.code).toBe('VALIDATION_ERROR');
    expect(body.error.requestId).toBeTruthy();
    expect(Array.isArray(body.error.details)).toBe(true);
    expect(JSON.stringify(body)).not.toContain('stack');

    await app.close();
  });

  it('never leaks stack traces or SQL details on unexpected 500 errors', async () => {
    const { pgPool, redis } = createMockDeps();
    const app = await buildApp({
      env: createTestEnv('production'),
      pgPool,
      db: {} as never,
      redis,
      disableLogger: true,
    });

    app.get(
      '/test-boom',
      { config: { authPolicy: { auth: 'public' }, rawStream: true } },
      async () => {
        throw new Error('SELECT * FROM users WHERE secret = 123 failed');
      },
    );

    app.get(
      '/test-app-err',
      { config: { authPolicy: { auth: 'public' }, rawStream: true } },
      async () => {
        throw new AppError(409, 'CONFLICT', 'Team name already taken');
      },
    );

    const boomRes = await app.inject({ method: 'GET', url: '/test-boom' });
    expect(boomRes.statusCode).toBe(500);
    const boomBody = boomRes.json();
    expect(boomBody.error.code).toBe('INTERNAL_ERROR');
    expect(boomBody.error.message).toBe('An unexpected internal error occurred');
    expect(JSON.stringify(boomBody)).not.toContain('SELECT');
    expect(JSON.stringify(boomBody)).not.toContain('stack');

    const appErrRes = await app.inject({ method: 'GET', url: '/test-app-err' });
    expect(appErrRes.statusCode).toBe(409);
    expect(appErrRes.json().error.code).toBe('CONFLICT');

    await app.close();
  });

  it('serves /docs-api in non-production and hides it in production', async () => {
    const { pgPool, redis } = createMockDeps();

    const devApp = await buildApp({
      env: createTestEnv('development'),
      pgPool,
      db: {} as never,
      redis,
      disableLogger: true,
    });
    const devDocs = await devApp.inject({ method: 'GET', url: '/docs-api/json' });
    expect(devDocs.statusCode).toBe(200);
    expect(devDocs.json().openapi).toBe('3.1.0');
    await devApp.close();

    const prodApp = await buildApp({
      env: createTestEnv('production'),
      pgPool,
      db: {} as never,
      redis,
      disableLogger: true,
    });
    const prodDocs = await prodApp.inject({ method: 'GET', url: '/docs-api/json' });
    expect(prodDocs.statusCode).toBe(404);
    await prodApp.close();
  });
});
