import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Pool } from 'pg';
import { buildApp } from '@/app.js';
import { parseEnv } from '@/config/env.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

async function exportOpenApi(): Promise<void> {
  const dummyEnv = parseEnv({
    NODE_ENV: 'development',
    PORT: '3000',
    LOG_LEVEL: 'silent',
    DATABASE_URL: 'postgresql://nexacorp:nexacorp@localhost:5432/nexacorp',
    REDIS_URL: 'redis://localhost:6379',
    JWT_ACCESS_SECRET: 'a'.repeat(32),
    JWT_REFRESH_SECRET: 'b'.repeat(32),
    COOKIE_SECRET: 'c'.repeat(32),
    ANSWER_HMAC_PEPPER: 'd'.repeat(32),
    ASSET_SIGNING_SECRET: 'e'.repeat(32),
    FIELD_ENCRYPTION_KEY: Buffer.alloc(32, 1).toString('base64'),
    CORS_ORIGINS: 'http://localhost:5173',
    ADMIN_BOOTSTRAP_EMAIL: 'admin@nexacorp.local',
    ADMIN_BOOTSTRAP_PASSWORD: 'StrongPassword123!',
    EVENT_REGISTRATION_CODE: 'NEXA-2026',
  });

  const noopPool = {
    query: async () => ({ rows: [] }),
    end: async () => undefined,
  } as unknown as Pool;

  const noopRedis = {
    ping: async () => 'PONG',
    quit: async () => 'OK' as const,
    get: async () => null,
    set: async () => 'OK' as const,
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

  const app = await buildApp({
    env: dummyEnv,
    pgPool: noopPool,
    db: {} as never,
    redis: noopRedis,
    disableLogger: true,
  });

  await app.ready();
  const spec = app.swagger();
  const outPath = path.resolve(__dirname, '../../../../docs/public/openapi.json');
  await fs.mkdir(path.dirname(outPath), { recursive: true });
  await fs.writeFile(outPath, JSON.stringify(spec, null, 2), 'utf-8');
  await app.close();
  process.stdout.write(`OpenAPI spec written to ${outPath}\n`);
}

void exportOpenApi();
