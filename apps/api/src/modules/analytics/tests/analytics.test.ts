import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '@/app.js';
import { parseEnv } from '@/config/env.js';
import { createDbConnection } from '@/db/index.js';
import { runMigrations } from '@/db/migrate.js';
import {
  hintUsage,
  missions,
  sessions,
  stages,
  teamMembers,
  teams,
  teamStageState,
  users,
} from '@/db/schema/index.js';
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
  private zsets = new Map<string, Map<string, number>>();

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
  async zadd(key: string, score: number, member: string): Promise<number> {
    let z = this.zsets.get(key);
    if (!z) {
      z = new Map();
      this.zsets.set(key, z);
    }
    const isNew = z.has(member) ? 0 : 1;
    z.set(member, score);
    return isNew;
  }
  async zrevrange(key: string, start: number, stop: number): Promise<string[]> {
    const z = this.zsets.get(key);
    if (!z) return [];
    const sorted = [...z.entries()].sort((a, b) => b[1] - a[1]).map((e) => e[0]);
    return sorted.slice(start, stop + 1);
  }
  async zrevrank(key: string, member: string): Promise<number | null> {
    const sorted = await this.zrevrange(key, 0, 10000);
    const idx = sorted.indexOf(member);
    return idx === -1 ? null : idx;
  }
  async zrem(key: string, ...members: string[]): Promise<number> {
    const z = this.zsets.get(key);
    if (!z) return 0;
    let c = 0;
    for (const m of members) if (z.delete(m)) c++;
    return c;
  }
  async zcard(key: string): Promise<number> {
    return this.zsets.get(key)?.size ?? 0;
  }
  clear(): void {
    this.store.clear();
    this.zsets.clear();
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
    FIELD_ENCRYPTION_KEY: Buffer.alloc(32, 17).toString('base64'),
    CORS_ORIGINS: 'http://localhost:5173',
    ADMIN_BOOTSTRAP_EMAIL: 'admin@nexacorp.local',
    ADMIN_BOOTSTRAP_PASSWORD: 'StrongAdminPassword123!',
    EVENT_REGISTRATION_CODE: 'NEXA-R2-2026',
  });
}

const canRunDbTests = await isPostgresReachable(TEST_DB_URL);

describe.skipIf(!canRunDbTests)('leaderboard tie-breaks, freeze, exports, certificates, and walkthrough', () => {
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
    pwHash = await hashPassword('StrongPassword!2026', { memoryCost: 19456 });
  });

  afterAll(async () => {
    if (conn) await conn.pool.end();
  });

  beforeEach(async () => {
    redis.clear();
    await conn.db.delete(hintUsage);
    await conn.db.delete(teamStageState);
    await conn.db.delete(stages);
    await conn.db.delete(missions);
    await conn.db.delete(teamMembers);
    await conn.db.delete(teams);
    await conn.db.delete(sessions);
    await conn.db.delete(users);
  });

  it('orders leaderboard by score, fewer hints, faster time; enforces freeze, CSV sanitization, cert, and walkthrough', async () => {
    const app = await buildApp({
      env,
      db: conn.db,
      pgPool: conn.pool,
      redis,
      disableLogger: true,
    });

    const org = await createUserToken('organizer', true);
    const p1 = await createUserToken('participant', false);

    const [mission] = await conn.db
      .insert(missions)
      .values({
        name: 'NexaCorp Live',
        status: 'ended',
        resultsRevealed: false,
        liveBoardEnabled: false,
        writeupPublic: false,
      })
      .returning();

    const [st1] = await conn.db
      .insert(stages)
      .values({
        missionId: mission!.id,
        position: 1,
        title: 'Stage 1',
        objective: 'Obj',
        points: 100,
        timeBudgetSeconds: 300,
      })
      .returning();

    const now = Date.now();
    // Team A: 500 pts, 1 hint, 600s
    // Team B: 500 pts, 0 hints, 900s -> ranks ABOVE Team A due to fewer hints!
    // Team C: 500 pts, 0 hints, 400s -> ranks #1 (fastest)!
    // Team D: =EVIL() name -> tests CSV formula sanitization
    const teamAId = randomUUID();
    const teamBId = randomUUID();
    const teamCId = randomUUID();
    const teamDId = randomUUID();

    await conn.db.insert(teams).values([
      {
        id: teamAId,
        name: 'Team A',
        inviteCode: 'AAAA11',
        status: 'finished',
        finalScore: 500,
        startedAt: new Date(now - 600_000),
        endedAt: new Date(now),
      },
      {
        id: teamBId,
        name: 'Team B',
        inviteCode: 'BBBB22',
        status: 'finished',
        finalScore: 500,
        startedAt: new Date(now - 900_000),
        endedAt: new Date(now),
      },
      {
        id: teamCId,
        name: 'Team C',
        inviteCode: 'CCCC33',
        status: 'finished',
        finalScore: 500,
        startedAt: new Date(now - 400_000),
        endedAt: new Date(now),
      },
      {
        id: teamDId,
        name: '=EVIL()',
        inviteCode: 'DDDD44',
        status: 'finished',
        finalScore: 100,
        startedAt: new Date(now - 500_000),
        endedAt: new Date(now),
      },
    ]);

    await conn.db.insert(teamMembers).values({
      teamId: teamAId,
      userId: p1.id,
      agentRole: 'agent1',
    });

    await conn.db.insert(hintUsage).values({
      teamId: teamAId,
      stageId: st1!.id,
      level: 1,
      costPoints: 10,
    });

    // Rebuild Redis leaderboard
    const rebuildRes = await app.inject({
      method: 'POST',
      url: '/admin/leaderboard/rebuild',
      cookies: { access_token: org.token },
    });
    expect(rebuildRes.statusCode).toBe(200);

    // Freeze mode: participant sees rankBand only, entries: []
    const frozenLb = await app.inject({
      method: 'GET',
      url: '/leaderboard',
      cookies: { access_token: p1.token },
    });
    expect(frozenLb.statusCode).toBe(200);
    expect(frozenLb.json().frozen).toBe(true);
    expect(frozenLb.json().entries).toHaveLength(0);
    expect(frozenLb.json().rankBand).toBeTruthy();

    // Certificate & walkthrough blocked before reveal
    const certBlocked = await app.inject({
      method: 'GET',
      url: '/me/certificate.pdf',
      cookies: { access_token: p1.token },
    });
    expect(certBlocked.statusCode).toBe(403);

    const walkBlocked = await app.inject({
      method: 'GET',
      url: '/public/case-walkthrough',
    });
    expect(walkBlocked.statusCode).toBe(403);

    // Spectator token works
    const specTok = await app.inject({
      method: 'POST',
      url: '/admin/leaderboard/spectator-token',
      cookies: { access_token: org.token },
    });
    const specLb = await app.inject({
      method: 'GET',
      url: `/spectator/leaderboard?token=${specTok.json().token}`,
    });
    expect(specLb.statusCode).toBe(200);
    expect(specLb.json().entries.map((e: { teamName: string }) => e.teamName)).toEqual([
      'Team C',
      'Team B',
      'Team A',
      '=EVIL()',
    ]);

    // CSV export sanitizes =EVIL()
    const csvRes = await app.inject({
      method: 'GET',
      url: '/admin/export/results.csv',
      cookies: { access_token: org.token },
    });
    expect(csvRes.statusCode).toBe(200);
    expect(csvRes.body).toContain("'=EVIL()");

    // Reveal results + public walkthrough
    await app.inject({
      method: 'POST',
      url: '/admin/mission/results-reveal',
      cookies: { access_token: org.token },
      payload: { resultsRevealed: true, writeupPublic: true },
    });

    const certOk = await app.inject({
      method: 'GET',
      url: '/me/certificate.pdf',
      cookies: { access_token: p1.token },
    });
    expect(certOk.statusCode).toBe(200);
    expect(certOk.headers['content-type']).toBe('application/pdf');
    expect(certOk.rawPayload.subarray(0, 5).toString('utf8')).toBe('%PDF-');

    const walkOk = await app.inject({
      method: 'GET',
      url: '/public/case-walkthrough',
    });
    expect(walkOk.statusCode).toBe(200);
    expect(walkOk.json().exitCode).toBe('FAKE_EXIT_00');

    await app.close();
  });
});
