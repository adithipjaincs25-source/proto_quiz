import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '@/app.js';
import { parseEnv } from '@/config/env.js';
import { createDbConnection } from '@/db/index.js';
import { runMigrations } from '@/db/migrate.js';
import {
  answerFields,
  contentSnapshots,
  evidenceItems,
  hints,
  missions,
  sessions,
  stages,
  teamMembers,
  teams,
  teamStageState,
  users,
} from '@/db/schema/index.js';
import { seedRealMission } from '@/db/seed-mission.js';
import { hashPassword } from '@/lib/crypto.js';
import { signAssetParams } from '@/lib/storage.js';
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
    FIELD_ENCRYPTION_KEY: Buffer.alloc(32, 15).toString('base64'),
    CORS_ORIGINS: 'http://localhost:5173',
    ADMIN_BOOTSTRAP_EMAIL: 'admin@nexacorp.local',
    ADMIN_BOOTSTRAP_PASSWORD: 'StrongAdminPassword123!',
    EVENT_REGISTRATION_CODE: 'NEXA-R2-2026',
  });
}

const canRunDbTests = await isPostgresReachable(TEST_DB_URL);

describe.skipIf(!canRunDbTests)('evidence, signed assets, OCC, publish/rollback, and answer-key leak guard', () => {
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
    await conn.db.delete(contentSnapshots);
    await conn.db.delete(teamStageState);
    await conn.db.delete(hints);
    await conn.db.delete(answerFields);
    await conn.db.delete(evidenceItems);
    await conn.db.delete(stages);
    await conn.db.delete(missions);
    await conn.db.delete(teamMembers);
    await conn.db.delete(teams);
    await conn.db.delete(sessions);
    await conn.db.delete(users);
  });

  it('enforces stage unlock IDOR, role filtering, signed URLs, and never leaks answers', async () => {
    const app = await buildApp({
      env,
      db: conn.db,
      pgPool: conn.pool,
      redis,
      disableLogger: true,
    });

    const { mainMissionId } = await seedRealMission(conn.db, env.ANSWER_HMAC_PEPPER);
    const { teamId, u1, u2 } = await createTeamWithTwoAgents();
    const otherTeam = await createTeamWithTwoAgents();

    const missionStages = await conn.db
      .select()
      .from(stages)
      .where(eq(stages.missionId, mainMissionId));

    // Unlock Stage 1 and Stage 4 for team1 (Stage 2 remains locked)
    const s1 = missionStages.find((s) => s.position === 1)!;
    const s4 = missionStages.find((s) => s.position === 4)!;
    await conn.db.insert(teamStageState).values([
      { teamId, stageId: s1.id, status: 'open', openedAt: new Date() },
      { teamId, stageId: s4.id, status: 'open', openedAt: new Date() },
    ]);

    // Locked stage 2 -> 403
    const lockedRes = await app.inject({
      method: 'GET',
      url: '/stages/2/evidence',
      cookies: { access_token: u1.token },
    });
    expect(lockedRes.statusCode).toBe(403);

    // Role filtering on Stage 1: agent1 sees only agent1/both; agent2 sees only agent2/both
    const a1Res = await app.inject({
      method: 'GET',
      url: '/stages/1/evidence',
      cookies: { access_token: u1.token },
    });
    expect(a1Res.statusCode).toBe(200);
    expect(a1Res.headers['cache-control']).toBe('private, max-age=30');
    expect(a1Res.json().items.every((i: { roleVisibility: string }) => i.roleVisibility !== 'agent2')).toBe(true);

    // ETag 304 support
    const etag = a1Res.headers.etag as string;
    const cached304 = await app.inject({
      method: 'GET',
      url: '/stages/1/evidence',
      cookies: { access_token: u1.token },
      headers: { 'if-none-match': etag },
    });
    expect(cached304.statusCode).toBe(304);

    const a2Res = await app.inject({
      method: 'GET',
      url: '/stages/1/evidence',
      cookies: { access_token: u2.token },
    });
    expect(a2Res.statusCode).toBe(200);
    expect(a2Res.json().items.every((i: { roleVisibility: string }) => i.roleVisibility !== 'agent1')).toBe(true);

    // Stage 4 signed URL for drive_map.png
    const s4Res = await app.inject({
      method: 'GET',
      url: '/stages/4/evidence',
      cookies: { access_token: u2.token },
    });
    expect(s4Res.statusCode).toBe(200);
    const mapItem = s4Res.json().items.find((i: { kind: string }) => i.kind === 'image');
    expect(mapItem.signedUrl).toContain('/evidence/files/drive_map.png?');

    const fileOk = await app.inject({
      method: 'GET',
      url: mapItem.signedUrl,
      cookies: { access_token: u2.token },
    });
    expect(fileOk.statusCode).toBe(200);
    expect(fileOk.headers['content-type']).toBe('image/png');

    // Tampered signature -> 403
    const tampered = await app.inject({
      method: 'GET',
      url: `${mapItem.signedUrl.slice(0, -4)}0000`,
      cookies: { access_token: u2.token },
    });
    expect(tampered.statusCode).toBe(403);

    // Expired signature -> 403
    const pastExp = Date.now() - 10_000;
    const expiredSig = signAssetParams({
      fileId: 'drive_map.png',
      teamId,
      expMs: pastExp,
      secret: env.ASSET_SIGNING_SECRET,
    });
    const expiredRes = await app.inject({
      method: 'GET',
      url: `/evidence/files/drive_map.png?exp=${pastExp}&sig=${expiredSig}`,
      cookies: { access_token: u2.token },
    });
    expect(expiredRes.statusCode).toBe(403);

    // Another team trying to use team1's signed URL -> 403
    const otherTeamRes = await app.inject({
      method: 'GET',
      url: mapItem.signedUrl,
      cookies: { access_token: otherTeam.u1.token },
    });
    expect(otherTeamRes.statusCode).toBe(403);

    // Answer-key leak check across participant-facing responses
    const combinedResponses = JSON.stringify([a1Res.json(), a2Res.json(), s4Res.json()]);
    expect(combinedResponses).not.toContain('FAKE_PASS_1');
    expect(combinedResponses).not.toContain('FAKE_EXIT_00');
    expect(combinedResponses).not.toContain('answerHmac');
    expect(combinedResponses).not.toContain('exitCodeHmac');

    await app.close();
  });

  it('enforces optimistic concurrency (409) and publish/rollback snapshots', async () => {
    const app = await buildApp({
      env,
      db: conn.db,
      pgPool: conn.pool,
      redis,
      disableLogger: true,
    });

    const org = await createUserToken('organizer', true);
    const { mainMissionId } = await seedRealMission(conn.db, env.ANSWER_HMAC_PEPPER);
    const [s1] = await conn.db
      .select()
      .from(stages)
      .where(eq(stages.missionId, mainMissionId));

    // Create draft item
    const createRes = await app.inject({
      method: 'POST',
      url: `/admin/missions/${mainMissionId}/stages/${s1!.id}/evidence`,
      cookies: { access_token: org.token },
      payload: {
        kind: 'note',
        title: 'Draft Note v1',
        body: { text: 'initial' },
        position: 9,
        status: 'draft',
      },
    });
    expect(createRes.statusCode).toBe(201);
    const itemId = createRes.json().item.id as string;
    const v1 = createRes.json().item.version as number;

    // Update with current If-Match -> 200
    const patchOk = await app.inject({
      method: 'PATCH',
      url: `/admin/evidence/${itemId}`,
      cookies: { access_token: org.token },
      headers: { 'if-match': String(v1) },
      payload: { title: 'Draft Note v2' },
    });
    expect(patchOk.statusCode).toBe(200);
    expect(patchOk.json().item.version).toBe(v1 + 1);

    // Stale If-Match -> 409 VERSION_CONFLICT
    const patchStale = await app.inject({
      method: 'PATCH',
      url: `/admin/evidence/${itemId}`,
      cookies: { access_token: org.token },
      headers: { 'if-match': String(v1) },
      payload: { title: 'Stale Overwrite' },
    });
    expect(patchStale.statusCode).toBe(409);

    // Publish -> snapshots & bumps contentVersion
    const pub1 = await app.inject({
      method: 'POST',
      url: '/admin/content/publish',
      cookies: { access_token: org.token },
      payload: { missionId: mainMissionId },
    });
    expect(pub1.statusCode).toBe(200);
    const snapVersion = pub1.json().contentVersion as number;

    // Delete item, then rollback to snapVersion -> item restored
    await app.inject({
      method: 'DELETE',
      url: `/admin/evidence/${itemId}`,
      cookies: { access_token: org.token },
    });

    const rollbackRes = await app.inject({
      method: 'POST',
      url: `/admin/content/rollback/${snapVersion}`,
      cookies: { access_token: org.token },
      payload: { missionId: mainMissionId },
    });
    expect(rollbackRes.statusCode).toBe(200);

    const [restored] = await conn.db
      .select()
      .from(evidenceItems)
      .where(eq(evidenceItems.id, itemId));
    expect(restored?.title).toBe('Draft Note v2');

    await app.close();
  });
});
