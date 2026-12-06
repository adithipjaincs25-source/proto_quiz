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
  teamNotes,
  teamNoteVersions,
  teams,
  teamStageState,
  users,
} from '@/db/schema/index.js';
import { SingleFlightCache } from '@/lib/cache.js';
import { hashPassword } from '@/lib/crypto.js';
import { EventBus } from '@/lib/events.js';
import { AsyncWriteQueue } from '@/lib/write-queue.js';
import { signAccessToken } from '@/modules/auth/tokens.js';
import { MissionRepo } from '@/modules/mission/repo.js';
import { MissionScheduler } from '@/modules/mission/scheduler.js';
import { activeSessionRedisKey } from '@/plugins/auth.js';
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
    FIELD_ENCRYPTION_KEY: Buffer.alloc(32, 19).toString('base64'),
    CORS_ORIGINS: 'http://localhost:5173',
    ADMIN_BOOTSTRAP_EMAIL: 'admin@nexacorp.local',
    ADMIN_BOOTSTRAP_PASSWORD: 'StrongAdminPassword123!',
    EVENT_REGISTRATION_CODE: 'NEXA-R2-2026',
  });
}

describe('single-flight cache coalescing & async write queue', () => {
  it('coalesces 50 parallel cache misses into exactly 1 DB load', async () => {
    const cache = new SingleFlightCache();
    let loaderCalls = 0;

    const results = await Promise.all(
      Array.from({ length: 50 }, () =>
        cache.getOrLoad('stage:1', 5000, async () => {
          loaderCalls++;
          await new Promise((r) => setTimeout(r, 20));
          return { items: [1, 2, 3] };
        }),
      ),
    );

    expect(loaderCalls).toBe(1);
    expect(results).toHaveLength(50);
    expect(results.every((r) => r.items.length === 3)).toBe(true);
  });

  it('batches and flushes async write queue cleanly on shutdown', async () => {
    const flushed: number[] = [];
    const queue = new AsyncWriteQueue<number>(
      async (batch) => {
        flushed.push(...batch);
      },
      { maxBatchSize: 50, maxBufferSize: 500, flushIntervalMs: 500 },
    );

    for (let i = 0; i < 125; i++) {
      queue.enqueue(i);
    }
    await queue.shutdown();

    expect(flushed).toHaveLength(125);
    expect(queue.depth).toBe(0);
  });
});

const canRunDbTests = await isPostgresReachable(TEST_DB_URL);

describe.skipIf(!canRunDbTests)('DB concurrency races: joins, notes OCC, and 5-instance scheduler', () => {
  const env = createTestEnv(TEST_DB_URL!);
  const redis = new InMemoryRedis();
  let conn: ReturnType<typeof createDbConnection>;
  let pwHash: string;

  async function createParticipant(idx: number) {
    const id = randomUUID();
    const sid = randomUUID();
    const familyId = randomUUID();
    await conn.db.insert(users).values({
      id,
      email: `conc-${idx}-${id.slice(0, 6)}@nexacorp.edu`,
      displayName: `Conc ${idx}`,
      passwordHash: pwHash,
      role: 'participant',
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
      { sub: id, role: 'participant', sid, family: familyId },
      env.JWT_ACCESS_SECRET,
    );
    return { id, token };
  }

  beforeAll(async () => {
    await runMigrations(TEST_DB_URL!);
    conn = createDbConnection(TEST_DB_URL!, 20);
    pwHash = await hashPassword('StrongPassword!2026', { memoryCost: 19456 });
  });

  afterAll(async () => {
    if (conn) await conn.pool.end();
  });

  beforeEach(async () => {
    redis.clear();
    await conn.db.delete(teamNoteVersions);
    await conn.db.delete(teamNotes);
    await conn.db.delete(teamStageState);
    await conn.db.delete(stages);
    await conn.db.delete(missions);
    await conn.db.delete(teamMembers);
    await conn.db.delete(teams);
    await conn.db.delete(sessions);
    await conn.db.delete(users);
  });

  it('resolves parallel notes OCC and 5-instance scheduler races with exactly-once winners', async () => {
    const app = await buildApp({
      env,
      db: conn.db,
      pgPool: conn.pool,
      redis,
      disableLogger: true,
    });

    const p1 = await createParticipant(1);
    const p2 = await createParticipant(2);
    const teamId = randomUUID();
    await conn.db.insert(teams).values({
      id: teamId,
      name: 'Race Team',
      inviteCode: 'RCE123',
      status: 'ready',
      readyA: true,
      readyB: true,
    });
    await conn.db.insert(teamMembers).values([
      { teamId, userId: p1.id, agentRole: 'agent1' },
      { teamId, userId: p2.id, agentRole: 'agent2' },
    ]);

    // 10 parallel notes updates at version 0 -> exactly 1 wins (200), 9 get 409
    const noteRes = await Promise.all(
      Array.from({ length: 10 }, (_, i) =>
        app.inject({
          method: 'PUT',
          url: '/team/notes',
          cookies: { access_token: i % 2 === 0 ? p1.token : p2.token },
          payload: { content: `edit-${i}`, version: 0 },
        }),
      ),
    );
    expect(noteRes.filter((r) => r.statusCode === 200)).toHaveLength(1);
    expect(noteRes.filter((r) => r.statusCode === 409)).toHaveLength(9);

    // 5 parallel scheduler instances racing to start 1 scheduled mission -> exactly 1 starts
    const repo = new MissionRepo(conn.db);
    const bus = new EventBus(redis);
    await repo.createMission({
      name: 'Race Mission',
      durationSeconds: 2700,
      scheduledStart: new Date(Date.now() - 1000),
      stages: [
        {
          position: 1,
          title: 'S1',
          objective: 'O1',
          points: 100,
          timeBudgetSeconds: 300,
          unlockRequiresPrevious: false,
        },
      ],
    });

    const schedulers = Array.from({ length: 5 }, () => new MissionScheduler(repo, bus));
    const ticks = await Promise.all(schedulers.map((s) => s.tick()));
    const startedCount = ticks.reduce((sum, t) => sum + t.startedMissionIds.length, 0);
    expect(startedCount).toBe(1);

    const [tAfter] = await conn.db.select().from(teams).where(eq(teams.id, teamId));
    expect(tAfter!.status).toBe('playing');

    await app.close();
  });
});
