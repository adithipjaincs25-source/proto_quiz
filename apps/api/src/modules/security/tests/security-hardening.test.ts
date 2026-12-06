import { randomUUID } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '@/app.js';
import { parseEnv } from '@/config/env.js';
import { createDbConnection } from '@/db/index.js';
import { runMigrations } from '@/db/migrate.js';
import {
  answerFields,
  auditLog,
  evidenceItems,
  missions,
  securityFlags,
  sessions,
  stages,
  teamMembers,
  teams,
  teamStageState,
  users,
} from '@/db/schema/index.js';
import { seedRealMission } from '@/db/seed-mission.js';
import { appendTamperEvidentAudit } from '@/lib/audit.js';
import { hashPassword } from '@/lib/crypto.js';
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

function createTestEnv(dbUrl: string, nodeEnv: 'test' | 'production' = 'test') {
  return parseEnv({
    NODE_ENV: nodeEnv,
    PORT: '3000',
    LOG_LEVEL: 'silent',
    DATABASE_URL: dbUrl,
    REDIS_URL: 'redis://localhost:6379',
    JWT_ACCESS_SECRET: 'a'.repeat(32),
    JWT_REFRESH_SECRET: 'b'.repeat(32),
    COOKIE_SECRET: 'c'.repeat(32),
    ANSWER_HMAC_PEPPER: 'd'.repeat(32),
    ASSET_SIGNING_SECRET: 'e'.repeat(32),
    FIELD_ENCRYPTION_KEY: Buffer.alloc(32, 18).toString('base64'),
    CORS_ORIGINS: 'http://localhost:5173',
    ADMIN_BOOTSTRAP_EMAIL: 'admin@nexacorp.local',
    ADMIN_BOOTSTRAP_PASSWORD: 'StrongAdminPassword123!',
    EVENT_REGISTRATION_CODE: 'NEXA-R2-2026',
  });
}

describe('startup schema audit, security headers, and CSRF', () => {
  it('fails startup if a route lacks schema.response', async () => {
    const env = createTestEnv('postgresql://u:p@localhost:5432/db');
    const app = await buildApp({
      env,
      pgPool: { query: async () => ({ rows: [] }), end: async () => undefined } as unknown as Pool,
      db: {} as never,
      redis: new InMemoryRedis(),
      disableLogger: true,
    });

    app.get('/missing-response-schema', { config: { authPolicy: { auth: 'public' } } }, async () => ({
      ok: true,
    }));

    await expect(app.ready()).rejects.toThrow(/Route schema audit failed/);
    await app.close();
  });

  it('sets strict Helmet CSP, HSTS, Permissions-Policy, and enforces CSRF + JSON depth', async () => {
    const env = createTestEnv('postgresql://u:p@localhost:5432/db', 'production');
    const app = await buildApp({
      env,
      pgPool: { query: async () => ({ rows: [{ '?column?': 1 }] }), end: async () => undefined } as unknown as Pool,
      db: {} as never,
      redis: new InMemoryRedis(),
      disableLogger: true,
    });

    const healthRes = await app.inject({ method: 'GET', url: '/healthz' });
    expect(healthRes.headers['x-content-type-options']).toBe('nosniff');
    expect(healthRes.headers['referrer-policy']).toBe('no-referrer');
    expect(healthRes.headers['content-security-policy']).toContain("default-src 'none'");
    expect(healthRes.headers['permissions-policy']).toContain('geolocation=()');

    // CSRF bad origin -> 403
    const badOrigin = await app.inject({
      method: 'POST',
      url: '/telemetry/focus',
      headers: { origin: 'https://evil.attacker.com' },
      payload: { lostFocus: true, durationMs: 100 },
    });
    expect(badOrigin.statusCode).toBe(403);
    expect(badOrigin.json().error.code).toBe('CSRF_ORIGIN_MISMATCH');

    // CSRF valid origin without double-submit token -> 403
    const noCsrfToken = await app.inject({
      method: 'POST',
      url: '/telemetry/focus',
      headers: { origin: 'http://localhost:5173' },
      payload: { lostFocus: true, durationMs: 100 },
    });
    expect(noCsrfToken.statusCode).toBe(403);
    expect(noCsrfToken.json().error.code).toBe('CSRF_TOKEN_INVALID');

    // JSON depth > 10 -> 400
    let deep: Record<string, unknown> = { leaf: 1 };
    for (let i = 0; i < 12; i++) deep = { nested: deep };
    const deepRes = await app.inject({
      method: 'POST',
      url: '/auth/login',
      payload: deep,
    });
    expect(deepRes.statusCode).toBe(400);
    expect(deepRes.json().error.code).toBe('JSON_DEPTH_EXCEEDED');

    await app.close();
  });
});

const canRunDbTests = await isPostgresReachable(TEST_DB_URL);

describe.skipIf(!canRunDbTests)('audit chain verify, focus telemetry, and full key-leak scan', () => {
  const env = createTestEnv(TEST_DB_URL!);
  const redis = new InMemoryRedis();
  let conn: ReturnType<typeof createDbConnection>;
  let pwHash: string;

  async function createUserToken(role: UserRole, totpEnabled: boolean) {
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
    await conn.db.execute(sql`TRUNCATE TABLE audit_log RESTART IDENTITY`);
    pwHash = await hashPassword('StrongPassword!2026', { memoryCost: 19456 });
  });

  afterAll(async () => {
    if (conn) await conn.pool.end();
  });

  beforeEach(async () => {
    redis.clear();
    await conn.db.delete(securityFlags);
    await conn.db.delete(teamStageState);
    await conn.db.delete(answerFields);
    await conn.db.delete(evidenceItems);
    await conn.db.delete(stages);
    await conn.db.delete(missions);
    await conn.db.delete(teamMembers);
    await conn.db.delete(teams);
    await conn.db.delete(sessions);
    await conn.db.delete(users);
  });

  it('verifies tamper-evident audit chain, focus telemetry flags, and scans all participant responses for leaks', async () => {
    const app = await buildApp({
      env,
      db: conn.db,
      pgPool: conn.pool,
      redis,
      disableLogger: true,
    });

    const org = await createUserToken('organizer', true);
    const p1 = await createUserToken('participant', false);

    // Append tamper-evident audit entries & verify
    await appendTamperEvidentAudit(conn.db, {
      actorId: org.id,
      actorRole: 'organizer',
      action: 'security.test.event',
      targetType: 'system',
      targetId: null,
      meta: { ok: true },
      ip: '127.0.0.1',
    });

    const verifyRes = await app.inject({
      method: 'GET',
      url: '/admin/audit/verify',
      cookies: { access_token: org.token },
    });
    expect(verifyRes.statusCode).toBe(200);
    expect(verifyRes.json().valid).toBe(true);
    expect(verifyRes.json().checkedCount).toBeGreaterThanOrEqual(1);

    // Seed real mission & create two teams
    const { mainMissionId } = await seedRealMission(conn.db, env.ANSWER_HMAC_PEPPER);
    const [s1] = await conn.db.select().from(stages).where(eq(stages.missionId, mainMissionId));

    const t1Id = randomUUID();
    const t2Id = randomUUID();
    await conn.db.insert(teams).values([
      { id: t1Id, name: 'Team One', inviteCode: 'ONE111', status: 'playing', startedAt: new Date() },
      { id: t2Id, name: 'Team Two', inviteCode: 'TWO222', status: 'playing', startedAt: new Date() },
    ]);
    await conn.db.insert(teamMembers).values({ teamId: t1Id, userId: p1.id, agentRole: 'agent1' });
    await conn.db.insert(teamStageState).values({
      teamId: t1Id,
      stageId: s1!.id,
      status: 'open',
      openedAt: new Date(),
    });

    // Focus telemetry -> 3rd call creates soft security_flag
    for (let i = 0; i < 3; i++) {
      const fRes = await app.inject({
        method: 'POST',
        url: '/telemetry/focus',
        cookies: { access_token: p1.token },
        payload: { lostFocus: true, durationMs: 5000 },
      });
      expect(fRes.statusCode).toBe(200);
    }

    const flagsRes = await app.inject({
      method: 'GET',
      url: '/admin/flags?unreviewedOnly=true',
      cookies: { access_token: org.token },
    });
    expect(flagsRes.statusCode).toBe(200);
    const focusFlag = flagsRes.json().flags.find(
      (f: { kind: string }) => f.kind === 'repeated_focus_loss',
    );
    expect(focusFlag).toBeTruthy();

    // Key-leak scan across all participant endpoints
    const endpoints = [
      '/me',
      '/teams/me',
      '/me/progress',
      '/stages/1/evidence',
      '/leaderboard',
      '/announcements',
      '/team/notes',
      '/team/board',
    ];
    const responses = await Promise.all(
      endpoints.map((url) =>
        app.inject({ method: 'GET', url, cookies: { access_token: p1.token } }),
      ),
    );

    const dump = JSON.stringify(responses.map((r) => r.json()));
    const forbiddenSubstrings = [
      'FAKE_PASS_1',
      'FAKE_EXIT_00',
      'RAVEN-27',
      'Dock 14',
      'TWO222', // other team's invite code
      'passwordHash',
      'refreshHash',
      'totpSecretEnc',
      'answerHmac',
      'exitCodeHmac',
      '$argon2id$',
    ];
    for (const secret of forbiddenSubstrings) {
      expect(dump).not.toContain(secret);
    }

    await app.close();
  });
});
