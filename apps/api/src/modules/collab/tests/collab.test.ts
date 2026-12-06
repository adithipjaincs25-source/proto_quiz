import { randomUUID } from 'node:crypto';
import type { ServerResponse } from 'node:http';
import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '@/app.js';
import { parseEnv } from '@/config/env.js';
import { createDbConnection } from '@/db/index.js';
import { runMigrations } from '@/db/migrate.js';
import {
  announcements,
  boardItems,
  evidenceItems,
  findings,
  missions,
  sessions,
  stages,
  teamMembers,
  teamMessages,
  teamNotes,
  teamNoteVersions,
  teams,
  teamStageState,
  teamSuspects,
  teamTimelines,
  users,
} from '@/db/schema/index.js';
import { hashPassword } from '@/lib/crypto.js';
import { EventBus, teamChannel } from '@/lib/events.js';
import { RealtimeHub } from '@/lib/realtime.js';
import { signAccessToken } from '@/modules/auth/tokens.js';
import { activeSessionRedisKey, type AgentRole, type UserRole } from '@/plugins/auth.js';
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
  private lists = new Map<string, string[]>();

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
  async rpush(key: string, ...values: string[]): Promise<number> {
    const list = this.lists.get(key) ?? [];
    list.push(...values);
    this.lists.set(key, list);
    return list.length;
  }
  async ltrim(key: string, start: number, stop: number): Promise<'OK'> {
    const list = this.lists.get(key) ?? [];
    const len = list.length;
    const s = start < 0 ? Math.max(0, len + start) : start;
    const e = stop < 0 ? len + stop : stop;
    this.lists.set(key, list.slice(s, e + 1));
    return 'OK';
  }
  async lrange(key: string, start: number, stop: number): Promise<string[]> {
    const list = this.lists.get(key) ?? [];
    if (stop === -1) return list.slice(start);
    return list.slice(start, stop + 1);
  }
  async zadd(): Promise<number> { return 1; }
  async zrevrange(): Promise<string[]> { return []; }
  async zrevrank(): Promise<number | null> { return null; }
  async zrem(): Promise<number> { return 0; }
  async zcard(): Promise<number> { return 0; }
  clear(): void {
    this.store.clear();
    this.lists.clear();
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
    FIELD_ENCRYPTION_KEY: Buffer.alloc(32, 16).toString('base64'),
    CORS_ORIGINS: 'http://localhost:5173',
    ADMIN_BOOTSTRAP_EMAIL: 'admin@nexacorp.local',
    ADMIN_BOOTSTRAP_PASSWORD: 'StrongAdminPassword123!',
    EVENT_REGISTRATION_CODE: 'NEXA-R2-2026',
  });
}

describe('RealtimeHub 500 SSE connections memory & channel isolation', () => {
  it('handles 500 concurrent SSE clients within a low memory budget and isolates channels', async () => {
    const redis = new InMemoryRedis();
    const hub = new RealtimeHub(redis, 1500);

    // Channel authorization isolation
    const participantChannels = hub.authorizeChannels('participant', 'team-a');
    expect(participantChannels).toEqual(['mission', 'team:team-a']);
    expect(participantChannels).not.toContain('team:team-b');
    expect(participantChannels).not.toContain('org');

    const orgChannels = hub.authorizeChannels('organizer', null);
    expect(orgChannels).toEqual(['mission', 'org']);

    const memBefore = process.memoryUsage().heapUsed;
    const chunks: number[] = [];

    for (let i = 0; i < 500; i++) {
      const mockRes = {
        writableEnded: false,
        destroyed: false,
        writableLength: 0,
        write: (chunk: string) => {
          chunks.push(chunk.length);
          return true;
        },
        end: () => undefined,
        destroy: () => undefined,
      } as unknown as ServerResponse;

      await hub.registerClient({
        userId: `user-${i}`,
        role: 'participant',
        teamId: `team-${i % 250}`,
        res: mockRes,
      });
    }

    expect(hub.connectionCount).toBe(500);
    hub.dispatchToLocalClients('mission', {
      id: '1-000001',
      channel: 'mission',
      type: 'mission.live',
      payload: { ok: true },
      ts: new Date().toISOString(),
    });
    expect(chunks).toHaveLength(500);

    const memDeltaMb = (process.memoryUsage().heapUsed - memBefore) / (1024 * 1024);
    expect(memDeltaMb).toBeLessThan(50);

    await hub.closeAll();
    expect(hub.connectionCount).toBe(0);
  });
});

const canRunDbTests = await isPostgresReachable(TEST_DB_URL);

describe.skipIf(!canRunDbTests)('collaboration APIs, OCC, IDOR, chat rate limit, and polling resume', () => {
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

  async function createTeamWithTwoAgents() {
    const u1 = await createUserToken('participant', false);
    const u2 = await createUserToken('participant', false);
    const teamId = randomUUID();
    await conn.db.insert(teams).values({
      id: teamId,
      name: `Team-${teamId.slice(0, 6)}`,
      inviteCode: teamId.slice(0, 6).toUpperCase(),
      status: 'playing',
      startedAt: new Date(),
    });
    await conn.db.insert(teamMembers).values([
      { teamId, userId: u1.id, agentRole: 'agent1' as AgentRole },
      { teamId, userId: u2.id, agentRole: 'agent2' as AgentRole },
    ]);
    return { teamId, u1, u2 };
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
    await conn.db.delete(announcements);
    await conn.db.delete(teamSuspects);
    await conn.db.delete(teamTimelines);
    await conn.db.delete(teamMessages);
    await conn.db.delete(findings);
    await conn.db.delete(boardItems);
    await conn.db.delete(teamNoteVersions);
    await conn.db.delete(teamNotes);
    await conn.db.delete(teamStageState);
    await conn.db.delete(evidenceItems);
    await conn.db.delete(stages);
    await conn.db.delete(missions);
    await conn.db.delete(teamMembers);
    await conn.db.delete(teams);
    await conn.db.delete(sessions);
    await conn.db.delete(users);
  });

  it('enforces notes OCC + 20KB limit, board IDOR, chat rate limit + escaping, and polling resume', async () => {
    const app = await buildApp({
      env,
      db: conn.db,
      pgPool: conn.pool,
      redis,
      disableLogger: true,
    });

    const teamA = await createTeamWithTwoAgents();
    const teamB = await createTeamWithTwoAgents();

    // Notes OCC & 413 > 20KB
    const n1 = await app.inject({
      method: 'PUT',
      url: '/team/notes',
      cookies: { access_token: teamA.u1.token },
      payload: { content: 'First clue', version: 0 },
    });
    expect(n1.statusCode).toBe(200);
    expect(n1.json().version).toBe(1);

    const nConflict = await app.inject({
      method: 'PUT',
      url: '/team/notes',
      cookies: { access_token: teamA.u2.token },
      payload: { content: 'Stale edit', version: 0 },
    });
    expect(nConflict.statusCode).toBe(409);
    expect(nConflict.json().error.details.currentVersion).toBe(1);

    const nTooBig = await app.inject({
      method: 'PUT',
      url: '/team/notes',
      cookies: { access_token: teamA.u1.token },
      payload: { content: 'x'.repeat(21 * 1024), version: 1 },
    });
    expect(nTooBig.statusCode).toBe(413);

    // Cross-team board IDOR
    const bCreate = await app.inject({
      method: 'POST',
      url: '/team/board',
      cookies: { access_token: teamA.u1.token },
      payload: { kind: 'clue', x: 10, y: 20, label: 'Team A Clue', tag: 'verified' },
    });
    expect(bCreate.statusCode).toBe(201);
    const boardId = bCreate.json().item.id as string;

    const idorDelete = await app.inject({
      method: 'DELETE',
      url: `/team/board/${boardId}`,
      cookies: { access_token: teamB.u1.token },
    });
    expect(idorDelete.statusCode).toBe(404);

    // Locked evidence reference on board -> 403
    const [m] = await conn.db.insert(missions).values({ name: 'M1' }).returning();
    const [st] = await conn.db
      .insert(stages)
      .values({
        missionId: m!.id,
        position: 1,
        title: 'S1',
        objective: 'O1',
        points: 100,
        timeBudgetSeconds: 300,
      })
      .returning();
    const [ev] = await conn.db
      .insert(evidenceItems)
      .values({
        stageId: st!.id,
        kind: 'note',
        title: 'Locked Ev',
        body: { text: 'secret' },
        position: 0,
        status: 'published',
      })
      .returning();

    const lockedBoardRef = await app.inject({
      method: 'POST',
      url: '/team/board',
      cookies: { access_token: teamA.u1.token },
      payload: { kind: 'clue', refEvidenceId: ev!.id, x: 0, y: 0, label: 'Ref', tag: 'none' },
    });
    expect(lockedBoardRef.statusCode).toBe(403);

    // Chat HTML escaping + 10 msgs / 10s rate limit
    const chatOk = await app.inject({
      method: 'POST',
      url: '/team/chat',
      cookies: { access_token: teamA.u1.token },
      payload: { body: '<script>alert(1)</script>' },
    });
    expect(chatOk.statusCode).toBe(201);
    expect(chatOk.json().message.body).toBe('&lt;script&gt;alert(1)&lt;/script&gt;');

    for (let i = 0; i < 9; i++) {
      const r = await app.inject({
        method: 'POST',
        url: '/team/chat',
        cookies: { access_token: teamA.u1.token },
        payload: { body: `msg ${i}` },
      });
      expect(r.statusCode).toBe(201);
    }
    const chatRateLimited = await app.inject({
      method: 'POST',
      url: '/team/chat',
      cookies: { access_token: teamA.u1.token },
      payload: { body: '11th msg' },
    });
    expect(chatRateLimited.statusCode).toBe(429);

    // Polling fallback & cross-team event isolation
    const bus = new EventBus(redis);
    await bus.publishTeamEvent(teamB.teamId, 'team.notes_updated', { secret: 'teamB' });

    const pollTeamA = await app.inject({
      method: 'GET',
      url: '/events/poll?since=0',
      cookies: { access_token: teamA.u1.token },
    });
    expect(pollTeamA.statusCode).toBe(200);
    const channels = pollTeamA.json().events.map((e: { channel: string }) => e.channel);
    expect(channels).not.toContain(teamChannel(teamB.teamId));
    expect(channels).toContain(teamChannel(teamA.teamId));

    await app.close();
  });
});
