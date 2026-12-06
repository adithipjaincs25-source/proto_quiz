import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '@/app.js';
import { parseEnv } from '@/config/env.js';
import { createDbConnection } from '@/db/index.js';
import { runMigrations } from '@/db/migrate.js';
import {
  missions,
  sessions,
  stages,
  teamMembers,
  teams,
  teamStageState,
  users,
} from '@/db/schema/index.js';
import { hashPassword } from '@/lib/crypto.js';
import { EventBus } from '@/lib/events.js';
import { signAccessToken } from '@/modules/auth/tokens.js';
import { MissionRepo } from '@/modules/mission/repo.js';
import { MissionScheduler } from '@/modules/mission/scheduler.js';
import { MissionService } from '@/modules/mission/service.js';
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
    FIELD_ENCRYPTION_KEY: Buffer.alloc(32, 14).toString('base64'),
    CORS_ORIGINS: 'http://localhost:5173',
    ADMIN_BOOTSTRAP_EMAIL: 'admin@nexacorp.local',
    ADMIN_BOOTSTRAP_PASSWORD: 'StrongAdminPassword123!',
    EVENT_REGISTRATION_CODE: 'NEXA-R2-2026',
  });
}

const canRunDbTests = await isPostgresReachable(TEST_DB_URL);

describe.skipIf(!canRunDbTests)('mission engine, scheduler race, pause/resume, and lockdown', () => {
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
    await conn.db.delete(teamStageState);
    await conn.db.delete(stages);
    await conn.db.delete(missions);
    await conn.db.delete(teamMembers);
    await conn.db.delete(teams);
    await conn.db.delete(sessions);
    await conn.db.delete(users);
  });

  it('allows only ONE scheduler instance to launch a scheduled mission under concurrent ticks', async () => {
    const repo = new MissionRepo(conn.db);
    const bus = new EventBus(redis);
    const schedA = new MissionScheduler(repo, bus);
    const schedB = new MissionScheduler(repo, bus);

    const past = new Date(Date.now() - 1000);
    const mission = await repo.createMission({
      name: 'NexaCorp Round 2',
      durationSeconds: 2700,
      scheduledStart: past,
      stages: [1, 2, 3, 4, 5].map((pos) => ({
        position: pos,
        title: `Stage ${pos}`,
        objective: `Objective ${pos}`,
        points: 100,
        timeBudgetSeconds: 540,
        unlockRequiresPrevious: true,
      })),
    });

    const teamId = randomUUID();
    await conn.db.insert(teams).values({
      id: teamId,
      name: 'Ready Team',
      inviteCode: 'RDY123',
      status: 'ready',
      readyA: true,
      readyB: true,
    });

    const [resA, resB] = await Promise.all([schedA.tick(), schedB.tick()]);
    const totalStarted = resA.startedMissionIds.length + resB.startedMissionIds.length;
    expect(totalStarted).toBe(1);

    const [updatedTeam] = await conn.db.select().from(teams).where(eq(teams.id, teamId));
    expect(updatedTeam!.status).toBe('playing');

    const teamStages = await conn.db
      .select()
      .from(teamStageState)
      .where(eq(teamStageState.teamId, teamId));
    expect(teamStages).toHaveLength(1);
    expect(teamStages[0]!.status).toBe('open');

    const liveEvents = redis.published.filter((p) => p.message.includes('mission.live'));
    expect(liveEvents).toHaveLength(1);
    expect(mission.id).toBeTruthy();
  });

  it('handles pause/resume ends_at math, illegal 409 transitions, timeout lock, lockdown 423, and /me/progress', async () => {
    const app = await buildApp({
      env,
      db: conn.db,
      pgPool: conn.pool,
      redis,
      disableLogger: true,
    });

    const org = await createUserToken('organizer', true);
    const student = await createUserToken('participant', false);

    // Create mission with 5 stages
    const createRes = await app.inject({
      method: 'POST',
      url: '/admin/missions',
      cookies: { access_token: org.token },
      payload: {
        name: 'NexaCorp Live Case',
        durationSeconds: 2700,
        stages: [1, 2, 3, 4, 5].map((pos) => ({
          position: pos,
          title: `Stage ${pos}`,
          objective: `Solve stage ${pos}`,
          points: 200,
          timeBudgetSeconds: 540,
          unlockRequiresPrevious: true,
        })),
      },
    });
    expect(createRes.statusCode).toBe(201);
    expect(createRes.headers['x-server-time']).toBeTruthy();
    const missionId = createRes.json().mission.id as string;

    // Illegal transition draft -> ended returns 409
    const illegalRes = await app.inject({
      method: 'POST',
      url: `/admin/missions/${missionId}/transition`,
      cookies: { access_token: org.token },
      payload: { to: 'ended' },
    });
    expect(illegalRes.statusCode).toBe(409);

    // Create and ready a team for the student
    const teamId = randomUUID();
    await conn.db.insert(teams).values({
      id: teamId,
      name: 'Trace Unit',
      inviteCode: 'TRC999',
      status: 'ready',
      readyA: true,
      readyB: true,
    });
    await conn.db.insert(teamMembers).values({
      teamId,
      userId: student.id,
      agentRole: 'agent1',
    });

    // Transition draft -> live at T0
    const repo = new MissionRepo(conn.db);
    const service = new MissionService(repo, redis, new EventBus(redis));
    const t0 = new Date('2026-12-06T10:00:00.000Z');
    const live = await service.transitionMission({
      missionId,
      to: 'live',
      actorId: org.id,
      actorRole: 'organizer',
      ip: '127.0.0.1',
      now: t0,
    });
    expect(live.endsAt).toBe('2026-12-06T10:45:00.000Z');

    // Pause at T0 + 100s, resume at T0 + 160s (+60s pause)
    await service.transitionMission({
      missionId,
      to: 'paused',
      actorId: org.id,
      actorRole: 'organizer',
      ip: '127.0.0.1',
      now: new Date(t0.getTime() + 100_000),
    });
    const resumed = await service.transitionMission({
      missionId,
      to: 'live',
      actorId: org.id,
      actorRole: 'organizer',
      ip: '127.0.0.1',
      now: new Date(t0.getTime() + 160_000),
    });
    expect(resumed.totalPausedSeconds).toBe(60);
    expect(resumed.endsAt).toBe('2026-12-06T10:46:00.000Z');

    // GET /me/progress restores exact stage state
    const progressRes = await app.inject({
      method: 'GET',
      url: '/me/progress',
      cookies: { access_token: student.token },
    });
    expect(progressRes.statusCode).toBe(200);
    expect(progressRes.json().stages).toHaveLength(5);
    expect(progressRes.json().stages[0].status).toBe('open');
    expect(progressRes.json().stages[1].status).toBe('locked');
    expect(progressRes.json().exitCodeUnlocked).toBe(false);

    // Emergency lockdown: writes throw 423, reads still work
    const lockRes = await app.inject({
      method: 'POST',
      url: '/admin/mission/lockdown',
      cookies: { access_token: org.token },
      payload: { lockdown: true },
    });
    expect(lockRes.statusCode).toBe(200);
    await expect(service.assertMissionWritable(new Date(t0.getTime() + 200_000))).rejects.toMatchObject({
      statusCode: 423,
      code: 'LOCKDOWN_ACTIVE',
    });

    const readDuringLockdown = await app.inject({
      method: 'GET',
      url: '/me/progress',
      cookies: { access_token: student.token },
    });
    expect(readDuringLockdown.statusCode).toBe(200);

    // Unlock and verify lazy timeout lock after endsAt
    await app.inject({
      method: 'POST',
      url: '/admin/mission/lockdown',
      cookies: { access_token: org.token },
      payload: { lockdown: false },
    });

    await expect(
      service.assertMissionWritable(new Date('2026-12-06T10:46:01.000Z')),
    ).rejects.toMatchObject({
      statusCode: 409,
      code: 'MISSION_ENDED',
    });

    await app.close();
  });
});
