import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { generateSync } from 'otplib';
import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '@/app.js';
import { parseEnv } from '@/config/env.js';
import { createDbConnection } from '@/db/index.js';
import { runMigrations } from '@/db/migrate.js';
import { securityFlags, sessions, users } from '@/db/schema/index.js';
import { decryptField, hashPassword } from '@/lib/crypto.js';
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
  async ping(): Promise<string> {
    return 'PONG';
  }
  async quit(): Promise<'OK'> {
    return 'OK';
  }
  async get(key: string): Promise<string | null> {
    return this.store.get(key) ?? null;
  }
  async set(key: string, value: string): Promise<'OK'> {
    this.store.set(key, value);
    return 'OK';
  }
  async del(...keys: string[]): Promise<number> {
    let count = 0;
    for (const k of keys) {
      if (this.store.delete(k)) count++;
    }
    return count;
  }
  async incr(key: string): Promise<number> {
    const next = Number(this.store.get(key) ?? '0') + 1;
    this.store.set(key, String(next));
    return next;
  }
  async expire(): Promise<number> {
    return 1;
  }
  async ttl(): Promise<number> {
    return 60;
  }
  async publish(): Promise<number> {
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
  }
}

function createAuthTestEnv(dbUrl: string) {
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
    FIELD_ENCRYPTION_KEY: Buffer.alloc(32, 11).toString('base64'),
    CORS_ORIGINS: 'http://localhost:5173',
    ADMIN_BOOTSTRAP_EMAIL: 'admin@nexacorp.local',
    ADMIN_BOOTSTRAP_PASSWORD: 'StrongAdminPassword123!',
    EVENT_REGISTRATION_CODE: 'NEXA-R2-2026',
  });
}

function extractCookie(setCookieHeader: string | string[] | undefined, name: string): string | undefined {
  const list = Array.isArray(setCookieHeader)
    ? setCookieHeader
    : setCookieHeader
      ? [setCookieHeader]
      : [];
  const match = list.find((c) => c.startsWith(`${name}=`));
  if (!match) return undefined;
  return match.split(';')[0]!.slice(name.length + 1);
}

const canRunDbTests = await isPostgresReachable(TEST_DB_URL);

describe('deny-by-default auth policy enforcement', () => {
  it('fails startup if any route omits config.authPolicy', async () => {
    const env = createAuthTestEnv('postgresql://nexacorp:pw@localhost:5432/nexacorp');
    const app = await buildApp({
      env,
      pgPool: { query: async () => ({ rows: [] }), end: async () => undefined } as unknown as Pool,
      db: {} as never,
      redis: new InMemoryRedis(),
      disableLogger: true,
    });

    app.get('/unprotected-oops', async () => ({ secret: true }));

    await expect(app.ready()).rejects.toThrow(/Deny-by-default auth policy violation/);
    await app.close();
  });
});

describe.skipIf(!canRunDbTests)('auth, sessions, rotation, 2FA, and RBAC', () => {
  const env = createAuthTestEnv(TEST_DB_URL!);
  const redis = new InMemoryRedis();
  let conn: ReturnType<typeof createDbConnection>;

  beforeAll(async () => {
    await runMigrations(TEST_DB_URL!);
    conn = createDbConnection(TEST_DB_URL!, 5);
  });

  afterAll(async () => {
    if (conn) await conn.pool.end();
  });

  beforeEach(async () => {
    redis.clear();
    await conn.db.delete(securityFlags);
    await conn.db.delete(sessions);
    await conn.db.delete(users);
  });

  it('registers, enforces password/code policy, sets secure cookies, and whitelists /me', async () => {
    const app = await buildApp({
      env,
      db: conn.db,
      pgPool: conn.pool,
      redis,
      disableLogger: true,
    });

    // Wrong registration code -> 403
    const badCode = await app.inject({
      method: 'POST',
      url: '/auth/register',
      payload: {
        email: 'student1@nexacorp.edu',
        rollNo: '22CS001',
        displayName: 'Agent One',
        password: 'StrongPassword!2026',
        registrationCode: 'WRONG-CODE',
      },
    });
    expect(badCode.statusCode).toBe(403);

    // Valid registration -> 201
    const regRes = await app.inject({
      method: 'POST',
      url: '/auth/register',
      payload: {
        email: 'student1@nexacorp.edu',
        rollNo: '22CS001',
        displayName: 'Agent One',
        password: 'StrongPassword!2026',
        registrationCode: 'NEXA-R2-2026',
      },
    });
    expect(regRes.statusCode).toBe(201);
    expect(regRes.json().user.passwordHash).toBeUndefined();

    // Unknown user vs wrong password -> identical error message
    const unknownLogin = await app.inject({
      method: 'POST',
      url: '/auth/login',
      payload: { email: 'nobody@nexacorp.edu', password: 'StrongPassword!2026' },
    });
    const wrongPwLogin = await app.inject({
      method: 'POST',
      url: '/auth/login',
      payload: { email: 'student1@nexacorp.edu', password: 'WrongPassword!2026' },
    });
    expect(unknownLogin.statusCode).toBe(401);
    expect(wrongPwLogin.statusCode).toBe(401);
    expect(unknownLogin.json().error.message).toBe(wrongPwLogin.json().error.message);

    // Valid login -> sets httpOnly, Secure, SameSite=Strict cookies
    const loginRes = await app.inject({
      method: 'POST',
      url: '/auth/login',
      payload: { email: 'student1@nexacorp.edu', password: 'StrongPassword!2026' },
    });
    expect(loginRes.statusCode).toBe(200);
    const setCookies = loginRes.headers['set-cookie'] as string[];
    const accessCookieHeader = setCookies.find((c) => c.startsWith('access_token='));
    const refreshCookieHeader = setCookies.find((c) => c.startsWith('refresh_token='));

    expect(accessCookieHeader).toContain('HttpOnly');
    expect(accessCookieHeader).toContain('Secure');
    expect(accessCookieHeader).toContain('SameSite=Strict');
    expect(refreshCookieHeader).toContain('Path=/auth/refresh');
    expect(refreshCookieHeader).toContain('HttpOnly');
    expect(refreshCookieHeader).toContain('Secure');

    const accessToken = extractCookie(setCookies, 'access_token')!;
    const meRes = await app.inject({
      method: 'GET',
      url: '/me',
      cookies: { access_token: accessToken },
    });
    expect(meRes.statusCode).toBe(200);
    expect(meRes.json().user.email).toBe('student1@nexacorp.edu');
    expect(meRes.json().user.passwordHash).toBeUndefined();
    expect(meRes.json().user.totpSecretEnc).toBeUndefined();

    await app.close();
  });

  it('enforces single active session and detects refresh token reuse', async () => {
    const app = await buildApp({
      env,
      db: conn.db,
      pgPool: conn.pool,
      redis,
      disableLogger: true,
    });

    await app.inject({
      method: 'POST',
      url: '/auth/register',
      payload: {
        email: 's2@nexacorp.edu',
        rollNo: '22CS002',
        displayName: 'Agent Two',
        password: 'StrongPassword!2026',
        registrationCode: 'NEXA-R2-2026',
      },
    });

    const login1 = await app.inject({
      method: 'POST',
      url: '/auth/login',
      payload: { email: 's2@nexacorp.edu', password: 'StrongPassword!2026' },
    });
    const access1 = extractCookie(login1.headers['set-cookie'], 'access_token')!;

    // Second login revokes first session
    const login2 = await app.inject({
      method: 'POST',
      url: '/auth/login',
      payload: { email: 's2@nexacorp.edu', password: 'StrongPassword!2026' },
    });
    const access2 = extractCookie(login2.headers['set-cookie'], 'access_token')!;
    const refresh2 = extractCookie(login2.headers['set-cookie'], 'refresh_token')!;

    const meWithOld = await app.inject({
      method: 'GET',
      url: '/me',
      cookies: { access_token: access1 },
    });
    expect(meWithOld.statusCode).toBe(401);

    const meWithNew = await app.inject({
      method: 'GET',
      url: '/me',
      cookies: { access_token: access2 },
    });
    expect(meWithNew.statusCode).toBe(200);

    // Rotate refresh2 -> gets refresh3
    const refreshRes = await app.inject({
      method: 'POST',
      url: '/auth/refresh',
      cookies: { refresh_token: refresh2 },
    });
    expect(refreshRes.statusCode).toBe(200);
    const access3 = extractCookie(refreshRes.headers['set-cookie'], 'access_token')!;

    // Replay old refresh2 -> REUSE DETECTED, revokes family & logs security_flag
    const replayRes = await app.inject({
      method: 'POST',
      url: '/auth/refresh',
      cookies: { refresh_token: refresh2 },
    });
    expect(replayRes.statusCode).toBe(401);
    expect(replayRes.json().error.code).toBe('TOKEN_REUSE_DETECTED');

    // Even access3 (from the same family) is now rejected
    const meAfterReuse = await app.inject({
      method: 'GET',
      url: '/me',
      cookies: { access_token: access3 },
    });
    expect(meAfterReuse.statusCode).toBe(401);

    const flags = await conn.db.select().from(securityFlags);
    expect(flags.some((f) => f.kind === 'refresh_token_reuse')).toBe(true);

    await app.close();
  });

  it('enforces RBAC and mandatory TOTP 2FA for organizer/admin', async () => {
    const app = await buildApp({
      env,
      db: conn.db,
      pgPool: conn.pool,
      redis,
      disableLogger: true,
    });

    const targetId = randomUUID();
    const orgId = randomUUID();
    const orgHash = await hashPassword('OrgStrongPassword!2026');
    const targetHash = await hashPassword('StudentPassword!2026');

    await conn.db.insert(users).values([
      {
        id: orgId,
        email: 'org@nexacorp.edu',
        displayName: 'Organizer',
        passwordHash: orgHash,
        role: 'organizer',
        totpEnabled: false,
        isActive: true,
      },
      {
        id: targetId,
        email: 'target@nexacorp.edu',
        displayName: 'Target Student',
        passwordHash: targetHash,
        role: 'participant',
        isActive: true,
      },
    ]);

    // Organizer logs in before 2FA setup
    const orgLogin = await app.inject({
      method: 'POST',
      url: '/auth/login',
      payload: { email: 'org@nexacorp.edu', password: 'OrgStrongPassword!2026' },
    });
    expect(orgLogin.statusCode).toBe(200);
    const orgAccess = extractCookie(orgLogin.headers['set-cookie'], 'access_token')!;

    // Organizer without 2FA cannot access admin endpoints -> 403 TOTP_REQUIRED
    const blockedAdmin = await app.inject({
      method: 'POST',
      url: `/admin/users/${targetId}/revoke-sessions`,
      cookies: { access_token: orgAccess },
    });
    expect(blockedAdmin.statusCode).toBe(403);
    expect(blockedAdmin.json().error.code).toBe('TOTP_REQUIRED');

    // Enroll + verify TOTP
    const enrollRes = await app.inject({
      method: 'POST',
      url: '/auth/2fa/enroll',
      cookies: { access_token: orgAccess },
    });
    expect(enrollRes.statusCode).toBe(200);
    expect(enrollRes.json().otpauthUri).toContain('otpauth://totp/');
    expect(enrollRes.json().qrDataUrl).toContain('data:image/png;base64,');

    const [orgRow] = await conn.db.select().from(users).where(eq(users.id, orgId));
    const secret = decryptField(orgRow!.totpSecretEnc!, env.FIELD_ENCRYPTION_KEY);
    const totpCode = generateSync({ secret });

    const verifyRes = await app.inject({
      method: 'POST',
      url: '/auth/2fa/verify',
      cookies: { access_token: orgAccess },
      payload: { code: totpCode },
    });
    expect(verifyRes.statusCode).toBe(200);
    const recoveryCodes = verifyRes.json().recoveryCodes as string[];
    expect(recoveryCodes).toHaveLength(10);

    // Next login requires 2FA step 2
    const step1 = await app.inject({
      method: 'POST',
      url: '/auth/login',
      payload: { email: 'org@nexacorp.edu', password: 'OrgStrongPassword!2026' },
    });
    expect(step1.json().requires2fa).toBe(true);
    const mfaToken = step1.json().mfaToken as string;

    // Complete step 2 with a single-use recovery code
    const step2 = await app.inject({
      method: 'POST',
      url: '/auth/2fa/login',
      payload: { mfaToken, recoveryCode: recoveryCodes[0]! },
    });
    expect(step2.statusCode).toBe(200);
    const orgAuthedAccess = extractCookie(step2.headers['set-cookie'], 'access_token')!;

    // Reusing same recovery code fails
    const step2Reuse = await app.inject({
      method: 'POST',
      url: '/auth/2fa/login',
      payload: { mfaToken, recoveryCode: recoveryCodes[0]! },
    });
    expect(step2Reuse.statusCode).toBe(401);

    // Now organizer CAN reset target user's password
    const resetRes = await app.inject({
      method: 'POST',
      url: `/admin/users/${targetId}/reset-password`,
      cookies: { access_token: orgAuthedAccess },
    });
    expect(resetRes.statusCode).toBe(200);
    expect(resetRes.json().mustChangePassword).toBe(true);
    expect(typeof resetRes.json().tempPassword).toBe('string');

    // Participant cannot call admin routes -> 403 FORBIDDEN
    const targetLogin = await app.inject({
      method: 'POST',
      url: '/auth/login',
      payload: { email: 'target@nexacorp.edu', password: resetRes.json().tempPassword },
    });
    const targetAccess = extractCookie(targetLogin.headers['set-cookie'], 'access_token')!;
    const participantAdminCall = await app.inject({
      method: 'POST',
      url: `/admin/users/${orgId}/revoke-sessions`,
      cookies: { access_token: targetAccess },
    });
    expect(participantAdminCall.statusCode).toBe(403);

    await app.close();
  });
});
