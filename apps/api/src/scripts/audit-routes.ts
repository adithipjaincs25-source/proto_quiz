import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { RouteOptions } from 'fastify';
import { buildApp } from '@/app.js';

interface RouteRow {
  method: string;
  url: string;
  auth: string;
  roles: string;
  validation: string;
  responseSchema: string;
  rateLimit: string;
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '../../../..');

function createStubRedis() {
  return {
    ping: async () => 'PONG',
    quit: async () => 'OK' as const,
    get: async () => null,
    set: async () => 'OK' as const,
    del: async () => 0,
    incr: async () => 1,
    expire: async () => 1,
    ttl: async () => 60,
    publish: async () => 0,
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

async function main() {
  const routes: RouteRow[] = [];
  const failures: string[] = [];

  const env = {
    NODE_ENV: 'test' as const,
    PORT: 0,
    LOG_LEVEL: 'silent' as const,
    DATABASE_URL: process.env.TEST_DATABASE_URL ?? 'postgresql://localhost:5432/nexacorp_test',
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
    ARGON_MEMORY_COST: 19456,
    ARGON_TIME_COST: 2,
    ARGON_PARALLELISM: 1,
  };

  const app = await buildApp({
    env: env as never,
    redis: createStubRedis(),
    db: {} as never,
    pgPool: { query: async () => ({ rows: [] }), end: async () => undefined } as never,
    disableLogger: true,
    onRouteAudit(route: RouteOptions) {
      if (route.url.startsWith('/docs-api')) return;
      const methods = Array.isArray(route.method) ? route.method : [route.method];
      const method = methods.join(',');
      if (method === 'HEAD' || method === 'OPTIONS') return;

      const label = `${method} ${route.url}`;
      const policy = route.config?.authPolicy;
      if (!policy) {
        failures.push(`${label}: missing config.authPolicy`);
      }

      const schema = route.schema as Record<string, unknown> | undefined;
      if (route.url.includes('/:') && !schema?.params) {
        failures.push(`${label}: missing schema.params`);
      }
      if (['POST', 'PUT', 'PATCH'].includes(method) && !route.config?.allowEmptyBody && !schema?.body) {
        failures.push(`${label}: missing schema.body (or allowEmptyBody)`);
      }
      if (!route.config?.rawStream && !schema?.response) {
        failures.push(`${label}: missing schema.response`);
      }

      const rlCfg = (route.config as { rateLimit?: { max?: number; timeWindow?: string | number } | false } | undefined)?.rateLimit;
      if (rlCfg === false) {
        failures.push(`${label}: rate limiting explicitly disabled`);
      }

      const parts: string[] = [];
      if (schema?.body) parts.push('body');
      if (schema?.params) parts.push('params');
      if (schema?.querystring) parts.push('query');

      routes.push({
        method,
        url: route.url,
        auth: policy?.auth ?? 'MISSING',
        roles: policy?.roles?.join(', ') ?? (policy?.auth === 'public' ? 'public' : 'any'),
        validation: parts.length > 0 ? parts.join('+') : 'none',
        responseSchema: route.config?.rawStream ? 'rawStream' : schema?.response ? 'Zod' : 'MISSING',
        rateLimit: rlCfg && typeof rlCfg === 'object' ? `${rlCfg.max ?? 'global'}/${rlCfg.timeWindow ?? 'win'}` : 'global',
      });
    },
  });

  await app.close();

  routes.sort((a, b) => a.url.localeCompare(b.url) || a.method.localeCompare(b.method));

  const lines = [
    '# Route Security & Schema Inventory',
    '',
    `Generated automatically by \`npm run audit:routes\`. Total routes: **${routes.length}**.`,
    '',
    '| Method | Path | Auth | Roles | Zod Validation | Response | Rate Limit |',
    '| --- | --- | --- | --- | --- | --- | --- |',
    ...routes.map(
      (r) =>
        `| \`${r.method}\` | \`${r.url}\` | \`${r.auth}\` | ${r.roles} | ${r.validation} | ${r.responseSchema} | ${r.rateLimit} |`,
    ),
    '',
  ];

  const outPath = path.join(repoRoot, 'docs/route-inventory.md');
  fs.writeFileSync(outPath, lines.join('\n'), 'utf8');

  if (failures.length > 0) {
    process.stderr.write(`Route audit FAILED (${failures.length} issues):\n- ${failures.join('\n- ')}\n`);
    process.exit(1);
  }

  process.stdout.write(`Route audit PASSED (${routes.length} routes documented in docs/route-inventory.md)\n`);
}

void main();
