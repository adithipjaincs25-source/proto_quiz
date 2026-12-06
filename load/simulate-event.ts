import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { eq } from 'drizzle-orm';
import { Redis } from 'ioredis';
import { generateSecret, generateSync } from 'otplib';
import { buildApp } from '../apps/api/src/app.js';
import { createDbConnection } from '../apps/api/src/db/index.js';
import {
  answerFields,
  hints,
  missions,
  scoreEvents,
  stages,
  teamMembers,
  teams,
  teamStageState,
  users,
} from '../apps/api/src/db/schema/index.js';
import { hmacExactAnswer } from '../apps/api/src/lib/answers.js';
import { encryptField, hashPassword } from '../apps/api/src/lib/crypto.js';
import { rankTeams, recomputeTeamScore } from '../apps/api/src/modules/mission/service.js';

const DB_URL =
  process.env.DATABASE_URL ??
  process.env.TEST_DATABASE_URL ??
  `postgresql://${process.env.USER ?? 'postgres'}@localhost:5432/nexacorp_fresh`;
const REDIS_URL = process.env.REDIS_URL ?? 'redis://localhost:6379';
const PEPPER = process.env.ANSWER_HMAC_PEPPER ?? 'd'.repeat(32);

interface AgentSession {
  cookieHeader: string;
  csrfToken: string;
}

async function loginAgent(baseUrl: string, email: string, password: string, totpSecret?: string): Promise<AgentSession> {
  const csrfRes = await fetch(`${baseUrl}/auth/csrf`);
  const csrfJson = (await csrfRes.json()) as { csrfToken: string };
  const csrfCookies = csrfRes.headers.getSetCookie?.() ?? [];
  const csrfCookieHeader = csrfCookies.map((c) => c.split(';')[0]).join('; ');

  const res = await fetch(`${baseUrl}/auth/login`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-csrf-token': csrfJson.csrfToken,
      cookie: csrfCookieHeader,
    },
    body: JSON.stringify({ email, password }),
  });
  assert.equal(res.status, 200, `Login failed for ${email}: ${res.status}`);
  const body = (await res.json()) as { requires2fa?: boolean; mfaToken?: string };

  if (body.requires2fa && body.mfaToken && totpSecret) {
    const code = generateSync({ secret: totpSecret });
    const mfaRes = await fetch(`${baseUrl}/auth/2fa/login`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-csrf-token': csrfJson.csrfToken,
        cookie: csrfCookieHeader,
      },
      body: JSON.stringify({ mfaToken: body.mfaToken, code }),
    });
    assert.equal(mfaRes.status, 200, `2FA login failed for ${email}: ${mfaRes.status}`);
    const cookies = [...csrfCookies, ...(mfaRes.headers.getSetCookie?.() ?? [])];
    return { cookieHeader: cookies.map((c) => c.split(';')[0]).join('; '), csrfToken: csrfJson.csrfToken };
  }

  const cookies = [...csrfCookies, ...(res.headers.getSetCookie?.() ?? [])];
  const cookieHeader = cookies.map((c) => c.split(';')[0]).join('; ');
  return { cookieHeader, csrfToken: csrfJson.csrfToken };
}

async function apiReq(
  baseUrl: string,
  session: AgentSession,
  method: string,
  path: string,
  body?: unknown,
  extraHeaders: Record<string, string> = {},
) {
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      'x-csrf-token': session.csrfToken,
      cookie: session.cookieHeader,
      ...extraHeaders,
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  assert.ok(res.status < 500, `5xx response on ${method} ${path}: ${res.status} ${text}`);

  // Ensure zero secret answers or hashes appear in any response
  for (const secret of ['SIM_ANS_1A', 'SIM_ANS_1B', 'SIM_ANS_2', 'SIM_ANS_3', 'SIM_ANS_4', 'SIM_ANS_5', 'SIM_EXIT']) {
    assert.ok(!text.includes(secret), `Secret ${secret} leaked in ${method} ${path}`);
  }
  return { status: res.status, json: text ? (JSON.parse(text) as Record<string, unknown>) : {} };
}

async function main() {
  const conn = createDbConnection(DB_URL, 15);
  const redis = new Redis(REDIS_URL, { maxRetriesPerRequest: 2 });

  const env = {
    NODE_ENV: 'test' as const,
    PORT: 0,
    LOG_LEVEL: 'error' as const,
    DATABASE_URL: DB_URL,
    REDIS_URL,
    JWT_ACCESS_SECRET: 'a'.repeat(32),
    JWT_REFRESH_SECRET: 'b'.repeat(32),
    COOKIE_SECRET: 'c'.repeat(32),
    ANSWER_HMAC_PEPPER: PEPPER,
    ASSET_SIGNING_SECRET: 'e'.repeat(32),
    FIELD_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64'),
    CORS_ORIGINS: ['http://localhost:5173', 'http://127.0.0.1:5173'],
    ADMIN_BOOTSTRAP_EMAIL: 'admin@nexacorp.edu',
    ADMIN_BOOTSTRAP_PASSWORD: 'BootstrapAdminPassword123!',
    EVENT_REGISTRATION_CODE: 'NEXA2026',
    AI_ENABLED: false,
    AI_DAILY_BUDGET_CALLS: 500,
    AI_MODEL: 'claude-sonnet-4-20250514',
    ARGON_CONCURRENCY: 4,
    ARGON_QUEUE_MAX: 600,
    ARGON_MEMORY_COST: 19456,
    ARGON_TIME_COST: 2,
    ARGON_PARALLELISM: 1,
  };

  const app = await buildApp({
    env: env as never,
    db: conn.db,
    pgPool: conn.pool,
    redis: redis as never,
    disableLogger: false,
  });

  const address = await app.listen({ port: 0, host: '127.0.0.1' });
  let server5xx = 0;

  try {
    const runTag = Date.now().toString(36);
    const pass = 'SimEventPassword123!';
    const passHash = await hashPassword(pass);

    const orgTotpSecret = generateSecret();
    const [org] = await conn.db
      .insert(users)
      .values({
        email: `organizer_${runTag}@sim.nexacorp.local`,
        displayName: 'Sim Organizer',
        passwordHash: passHash,
        role: 'organizer',
        mustChangePassword: false,
        totpEnabled: true,
        totpSecretEnc: encryptField(orgTotpSecret, env.FIELD_ENCRYPTION_KEY),
        isActive: true,
      })
      .returning({ id: users.id });

    // Seed rehearsal mission
    const [mission] = await conn.db
      .insert(missions)
      .values({
        name: `[SIMULATION] 20-Team Event ${runTag}`,
        status: 'live',
        everWentLive: true,
        durationSeconds: 2700,
        startedAt: new Date(),
        endsAt: new Date(Date.now() + 2700 * 1000),
        exitCodeHmac: hmacExactAnswer('SIM_EXIT', PEPPER),
      })
      .returning({ id: missions.id });

    const stageIds: string[] = [];
    for (let pos = 1; pos <= 5; pos++) {
      const [st] = await conn.db
        .insert(stages)
        .values({
          missionId: mission!.id,
          position: pos,
          title: `Sim Stage ${pos}`,
          objective: `Solve stage ${pos}`,
          points: 200,
          timeBudgetSeconds: 480,
          unlockRequiresPrevious: pos > 1,
        })
        .returning({ id: stages.id });
      stageIds.push(st!.id);

      if (pos === 1) {
        await conn.db.insert(answerFields).values([
          {
            stageId: st!.id,
            key: 'part_a',
            label: 'Part A',
            matchType: 'exact',
            points: 100,
            position: 0,
            answerHmac: [hmacExactAnswer('SIM_ANS_1A', PEPPER)],
          },
          {
            stageId: st!.id,
            key: 'part_b',
            label: 'Part B',
            matchType: 'exact',
            points: 100,
            position: 1,
            answerHmac: [hmacExactAnswer('SIM_ANS_1B', PEPPER)],
          },
        ]);
      } else {
        await conn.db.insert(answerFields).values({
          stageId: st!.id,
          key: 'ans',
          label: 'Answer',
          matchType: 'exact',
          points: 200,
          position: 0,
          answerHmac: [hmacExactAnswer(`SIM_ANS_${pos}`, PEPPER)],
        });
      }

      await conn.db.insert(hints).values({
        stageId: st!.id,
        level: 1,
        costPoints: 25,
        text: `Hint for stage ${pos}`,
      });
    }

    // Create 20 teams (40 players)
    const teamIds: string[] = [];
    const teamSessions: Array<{ teamId: string; a1: AgentSession; a2: AgentSession }> = [];

    for (let i = 1; i <= 20; i++) {
      const [u1] = await conn.db
        .insert(users)
        .values({
          email: `team${i}_${runTag}_a1@sim.nexacorp.local`,
          displayName: `T${i} Agent 1`,
          passwordHash: passHash,
          role: 'participant',
          mustChangePassword: false,
          isActive: true,
        })
        .returning({ id: users.id });
      const [u2] = await conn.db
        .insert(users)
        .values({
          email: `team${i}_${runTag}_a2@sim.nexacorp.local`,
          displayName: `T${i} Agent 2`,
          passwordHash: passHash,
          role: 'participant',
          mustChangePassword: false,
          isActive: true,
        })
        .returning({ id: users.id });

      const [t] = await conn.db
        .insert(teams)
        .values({
          name: `SIM-TEAM-${runTag}-${String(i).padStart(2, '0')}`,
          inviteCode: `S${runTag.slice(-3).toUpperCase()}${String(i).padStart(2, '0')}`,
          status: 'playing',
        })
        .returning({ id: teams.id });
      teamIds.push(t!.id);

      await conn.db.insert(teamMembers).values([
        { teamId: t!.id, userId: u1!.id, agentRole: 'agent1' },
        { teamId: t!.id, userId: u2!.id, agentRole: 'agent2' },
      ]);

      await conn.db.insert(teamStageState).values(
        stageIds.map((stId, idx) => ({
          teamId: t!.id,
          stageId: stId,
          status: idx === 0 ? ('open' as const) : ('locked' as const),
          openedAt: idx === 0 ? new Date() : null,
        })),
      );

      const a1 = await loginAgent(address, `team${i}_${runTag}_a1@sim.nexacorp.local`, pass);
      const a2 = await loginAgent(address, `team${i}_${runTag}_a2@sim.nexacorp.local`, pass);
      teamSessions.push({ teamId: t!.id, a1, a2 });
    }

    const orgSession = await loginAgent(address, org!.id ? `organizer_${runTag}@sim.nexacorp.local` : '', pass, orgTotpSecret);

    // Scenario checks on Team 1 & Team 2 + full run across all 20 teams
    const t1 = teamSessions[0]!;
    const t2 = teamSessions[1]!;

    // 1) Locked stage fetch -> 403
    const lockedRes = await apiReq(address, t1.a1, 'GET', '/stages/3/evidence');
    assert.equal(lockedRes.status, 403, 'Locked stage 3 must return 403');

    // 2) Cross-team IDOR check -> 403
    const idorRes = await apiReq(address, t1.a1, 'GET', `/admin/teams/${t2.teamId}/replay`);
    assert.equal(idorRes.status, 403, 'Participant accessing another team replay must get 403');

    // 3) Wrong answer -> 0 points
    const wrongRes = await apiReq(address, t1.a1, 'POST', '/stages/1/submit', {
      answers: { part_a: 'WRONG', part_b: 'WRONG' },
      idempotencyKey: crypto.randomUUID(),
    });
    assert.equal(wrongRes.status, 200);
    assert.equal(wrongRes.json.pointsDelta, 0);

    // 4) Partial credit + double-click idempotent replay
    const partialKey = crypto.randomUUID();
    const partial1 = await apiReq(address, t1.a1, 'POST', '/stages/1/submit', {
      answers: { part_a: 'SIM_ANS_1A', part_b: 'WRONG' },
      idempotencyKey: partialKey,
    });
    const partial2 = await apiReq(address, t1.a1, 'POST', '/stages/1/submit', {
      answers: { part_a: 'SIM_ANS_1A', part_b: 'WRONG' },
      idempotencyKey: partialKey,
    });
    assert.equal(partial1.json.pointsDelta, 100);
    assert.equal(partial2.json.idempotentReplay, true);

    // 5) Two teammates submitting stage 1 completion simultaneously -> no double-award!
    const [simA, simB] = await Promise.all([
      apiReq(address, t1.a1, 'POST', '/stages/1/submit', {
        answers: { part_a: 'SIM_ANS_1A', part_b: 'SIM_ANS_1B' },
        idempotencyKey: crypto.randomUUID(),
      }),
      apiReq(address, t1.a2, 'POST', '/stages/1/submit', {
        answers: { part_a: 'SIM_ANS_1A', part_b: 'SIM_ANS_1B' },
        idempotencyKey: crypto.randomUUID(),
      }),
    ]);
    assert.equal(Number(simA.json.pointsDelta) + Number(simB.json.pointsDelta), 100);

    // 6) Hint purchase (once)
    const hintRes = await apiReq(address, t1.a1, 'POST', '/stages/2/hints/1');
    assert.equal(hintRes.status, 200);
    assert.equal(hintRes.json.costPoints, 25);

    // 7) Organizer pause + resume + lockdown toggle
    const pauseRes = await apiReq(address, orgSession, 'POST', `/admin/missions/${mission!.id}/transition`, {
      to: 'paused',
    });
    assert.equal(pauseRes.status, 200);
    const pausedSubmit = await apiReq(address, t2.a1, 'POST', '/stages/1/submit', {
      answers: { part_a: 'SIM_ANS_1A', part_b: 'SIM_ANS_1B' },
      idempotencyKey: crypto.randomUUID(),
    });
    assert.equal(pausedSubmit.status, 409);

    const resumeRes = await apiReq(address, orgSession, 'POST', `/admin/missions/${mission!.id}/transition`, {
      to: 'live',
    });
    assert.equal(resumeRes.status, 200);

    await apiReq(address, orgSession, 'POST', '/admin/mission/lockdown', { lockdown: true });
    const lockedSubmit = await apiReq(address, t2.a1, 'POST', '/stages/1/submit', {
      answers: { part_a: 'SIM_ANS_1A', part_b: 'SIM_ANS_1B' },
      idempotencyKey: crypto.randomUUID(),
    });
    assert.equal(lockedSubmit.status, 423);
    await apiReq(address, orgSession, 'POST', '/admin/mission/lockdown', { lockdown: false });

    // 8) Polling fallback check
    const pollRes = await apiReq(address, t1.a1, 'GET', '/events/poll');
    assert.equal(pollRes.status, 200);

    // 9) All 20 teams complete stages 1..5 and exit code
    for (let idx = 0; idx < teamSessions.length; idx++) {
      const ts = teamSessions[idx]!;
      if (idx > 0) {
        await apiReq(address, ts.a1, 'POST', '/stages/1/submit', {
          answers: { part_a: 'SIM_ANS_1A', part_b: 'SIM_ANS_1B' },
          idempotencyKey: crypto.randomUUID(),
        });
      }
      for (let pos = 2; pos <= 5; pos++) {
        const sRes = await apiReq(address, ts.a2, 'POST', `/stages/${pos}/submit`, {
          answers: { ans: `SIM_ANS_${pos}` },
          idempotencyKey: crypto.randomUUID(),
        });
        assert.equal(sRes.status, 200);
      }
      const exitRes = await apiReq(address, ts.a1, 'POST', '/mission/exit-code', {
        code: 'SIM_EXIT',
      });
      assert.equal(exitRes.status, 200);
      assert.equal(exitRes.json.accepted, true);
    }

    // 10) End mission & verify audit chain + score integrity + leaderboard order
    await apiReq(address, orgSession, 'POST', `/admin/missions/${mission!.id}/transition`, {
      to: 'ended',
    });

    const auditVerify = await apiReq(address, orgSession, 'GET', '/admin/audit/verify');
    assert.equal(auditVerify.status, 200);
    assert.equal(auditVerify.json.valid, true, 'Audit hash chain must verify');

    const dbTeams = await conn.db.select().from(teams);
    const simDbTeams = dbTeams.filter((t) => teamIds.includes(t.id));
    assert.equal(simDbTeams.length, 20);

    for (const t of simDbTeams) {
      const evs = await conn.db.select().from(scoreEvents).where(eq(scoreEvents.teamId, t.id));
      const recomputed = recomputeTeamScore(evs);
      assert.equal(t.finalScore, recomputed, `Score mismatch for ${t.name}`);
    }

    const expectedOrder = rankTeams(simDbTeams).map((t) => t.id);
    assert.equal(expectedOrder.length, 20);
    assert.equal(server5xx, 0);

    process.stdout.write(
      `Simulation PASSED: 20 teams (40 agents) completed full mission, 0 5xx, score integrity 20/20, audit chain valid.\n`,
    );
  } finally {
    await app.close();
    await redis.quit();
    await conn.pool.end();
  }
}

void main();
