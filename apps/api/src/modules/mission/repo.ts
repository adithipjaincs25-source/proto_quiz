import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import type { DbClient } from '@/db/index.js';
import type { MissionStatus } from './schema.js';
import {
  answerFields,
  auditLog,
  evidenceItems,
  hints,
  hintUsage,
  missions,
  scoreEvents,
  stages,
  submissions,
  teams,
  teamStageState,
} from '@/db/schema/index.js';
import { hmacExactAnswer, normalizeAnswer } from '@/lib/answers.js';
import { computeAuditHash } from '@/lib/audit.js';
import { AppError } from '@/lib/errors.js';

export type TxClient = Parameters<Parameters<DbClient['transaction']>[0]>[0];

export interface MissionRecord {
  id: string;
  name: string;
  status: MissionStatus;
  scheduledStart: Date | null;
  startedAt: Date | null;
  endsAt: Date | null;
  pausedAt: Date | null;
  totalPausedSeconds: number;
  durationSeconds: number;
  everWentLive: boolean;
  lockdown: boolean;
  resultsRevealed: boolean;
  version: number;
}

const LEGAL_TRANSITIONS: Record<MissionStatus, MissionStatus[]> = {
  draft: ['scheduled', 'live'],
  scheduled: ['live', 'draft'],
  live: ['paused', 'ended'],
  paused: ['live', 'ended'],
  ended: ['frozen'],
  frozen: [],
};

export function isLegalMissionTransition(from: MissionStatus, to: MissionStatus): boolean {
  return LEGAL_TRANSITIONS[from].includes(to);
}

export class MissionRepo {
  constructor(private readonly db: DbClient) {}

  async getLatestMission(): Promise<MissionRecord | null> {
    const [row] = await this.db
      .select()
      .from(missions)
      .orderBy(sql`${missions.createdAt} DESC`)
      .limit(1);
    return row ?? null;
  }

  async getMissionById(id: string): Promise<MissionRecord | null> {
    const [row] = await this.db.select().from(missions).where(eq(missions.id, id)).limit(1);
    return row ?? null;
  }

  async createMission(input: {
    name: string;
    durationSeconds: number;
    scheduledStart?: Date | null;
    stages?: Array<{
      position: number;
      title: string;
      objective: string;
      points: number;
      timeBudgetSeconds: number;
      unlockRequiresPrevious: boolean;
    }>;
  }): Promise<MissionRecord> {
    return this.db.transaction(async (tx) => {
      const [created] = await tx
        .insert(missions)
        .values({
          name: input.name,
          durationSeconds: input.durationSeconds,
          scheduledStart: input.scheduledStart ?? null,
          status: input.scheduledStart ? 'scheduled' : 'draft',
        })
        .returning();

      if (input.stages && input.stages.length > 0) {
        await tx.insert(stages).values(
          input.stages.map((s) => ({
            missionId: created!.id,
            ...s,
          })),
        );
      }

      return created!;
    });
  }

  async updateMission(
    id: string,
    patch: {
      name?: string | undefined;
      durationSeconds?: number | undefined;
      scheduledStart?: Date | null | undefined;
      resultsRevealed?: boolean | undefined;
    },
  ): Promise<MissionRecord | null> {
    const [updated] = await this.db
      .update(missions)
      .set({
        ...patch,
        version: sql`${missions.version} + 1`,
      })
      .where(eq(missions.id, id))
      .returning();
    return updated ?? null;
  }

  async upsertStages(
    missionId: string,
    stageList: Array<{
      position: number;
      title: string;
      objective: string;
      points: number;
      timeBudgetSeconds: number;
      unlockRequiresPrevious: boolean;
    }>,
  ): Promise<void> {
    await this.db.transaction(async (tx) => {
      for (const s of stageList) {
        await tx
          .insert(stages)
          .values({
            missionId,
            ...s,
          })
          .onConflictDoUpdate({
            target: [stages.missionId, stages.position],
            set: {
              title: s.title,
              objective: s.objective,
              points: s.points,
              timeBudgetSeconds: s.timeBudgetSeconds,
              unlockRequiresPrevious: s.unlockRequiresPrevious,
              version: sql`${stages.version} + 1`,
            },
          });
      }
    });
  }

  async transitionMission(input: {
    missionId: string;
    to: MissionStatus;
    now: Date;
    actorId: string | null;
    actorRole: string;
    ip: string | null;
  }): Promise<{ from: MissionStatus; mission: MissionRecord }> {
    return this.db.transaction(async (tx) => {
      const result = await this.transitionMissionInTx(tx, input);
      return result;
    });
  }

  async transitionMissionInTx(
    tx: TxClient,
    input: {
      missionId: string;
      to: MissionStatus;
      now: Date;
      actorId: string | null;
      actorRole: string;
      ip: string | null;
    },
  ): Promise<{ from: MissionStatus; mission: MissionRecord }> {
    const locked = await tx.execute(
      sql`SELECT id, name, status, scheduled_start, started_at, ends_at, paused_at,
                 total_paused_seconds, duration_seconds, ever_went_live, lockdown,
                 results_revealed, version
          FROM missions WHERE id = ${input.missionId} FOR UPDATE`,
    );

    const raw = locked.rows[0] as
      | {
          id: string;
          name: string;
          status: MissionStatus;
          scheduled_start: Date | null;
          started_at: Date | null;
          ends_at: Date | null;
          paused_at: Date | null;
          total_paused_seconds: number;
          duration_seconds: number;
          ever_went_live: boolean;
          lockdown: boolean;
          results_revealed: boolean;
          version: number;
        }
      | undefined;

    if (!raw) {
      throw new Error('MISSION_NOT_FOUND');
    }

    const from = raw.status;
    if (!isLegalMissionTransition(from, input.to)) {
      throw new Error(`ILLEGAL_TRANSITION:${from}->${input.to}`);
    }

    const patch: Partial<typeof missions.$inferInsert> = {
      status: input.to,
      version: raw.version + 1,
    };

    if (input.to === 'live') {
      if (from === 'draft' || from === 'scheduled') {
        const endsAt = new Date(input.now.getTime() + raw.duration_seconds * 1000);
        patch.startedAt = input.now;
        patch.endsAt = endsAt;
        patch.pausedAt = null;
        patch.totalPausedSeconds = 0;
        patch.everWentLive = true;
      } else if (from === 'paused' && raw.paused_at && raw.ends_at) {
        const pausedDeltaSeconds = Math.max(
          0,
          Math.round((input.now.getTime() - new Date(raw.paused_at).getTime()) / 1000),
        );
        patch.totalPausedSeconds = raw.total_paused_seconds + pausedDeltaSeconds;
        patch.endsAt = new Date(new Date(raw.ends_at).getTime() + pausedDeltaSeconds * 1000);
        patch.pausedAt = null;
      }
    } else if (input.to === 'paused') {
      patch.pausedAt = input.now;
    } else if (input.to === 'ended') {
      if (from === 'paused' && raw.paused_at && raw.ends_at) {
        const pausedDeltaSeconds = Math.max(
          0,
          Math.round((input.now.getTime() - new Date(raw.paused_at).getTime()) / 1000),
        );
        patch.totalPausedSeconds = raw.total_paused_seconds + pausedDeltaSeconds;
        patch.pausedAt = null;
      }
    }

    const [updated] = await tx
      .update(missions)
      .set(patch)
      .where(eq(missions.id, input.missionId))
      .returning();

    if (input.to === 'live' && (from === 'draft' || from === 'scheduled')) {
      await this.activateReadyTeamsInTx(tx, input.missionId, input.now);
    } else if (input.to === 'ended') {
      await tx
        .update(teams)
        .set({ status: 'finished', endedAt: input.now })
        .where(eq(teams.status, 'playing'));
    }

    await this.appendAuditInTx(tx, {
      actorId: input.actorId,
      actorRole: input.actorRole,
      action: `mission.transition.${from}_to_${input.to}`,
      targetType: 'mission',
      targetId: input.missionId,
      meta: { from, to: input.to },
      ip: input.ip,
    });

    return { from, mission: updated! };
  }

  private async activateReadyTeamsInTx(tx: TxClient, missionId: string, now: Date): Promise<void> {
    const readyTeams = await tx
      .update(teams)
      .set({
        status: 'playing',
        startedAt: now,
        version: sql`${teams.version} + 1`,
      })
      .where(eq(teams.status, 'ready'))
      .returning({ id: teams.id });

    if (readyTeams.length === 0) return;

    const [stage1] = await tx
      .select({ id: stages.id })
      .from(stages)
      .where(and(eq(stages.missionId, missionId), eq(stages.position, 1)))
      .limit(1);

    if (!stage1) return;

    await tx
      .insert(teamStageState)
      .values(
        readyTeams.map((t) => ({
          teamId: t.id,
          stageId: stage1.id,
          status: 'open' as const,
          openedAt: now,
        })),
      )
      .onConflictDoNothing();
  }

  async startSingleTeam(missionId: string, teamId: string, now: Date): Promise<void> {
    await this.db.transaction(async (tx) => {
      const [mission] = await tx
        .select({ status: missions.status })
        .from(missions)
        .where(eq(missions.id, missionId))
        .limit(1);

      if (!mission || mission.status !== 'live') {
        throw new Error('MISSION_NOT_LIVE');
      }

      const [team] = await tx.select().from(teams).where(eq(teams.id, teamId)).limit(1);
      if (!team) throw new Error('TEAM_NOT_FOUND');
      if (team.status === 'disqualified' || team.status === 'finished') {
        throw new Error('INVALID_TEAM_STATE');
      }

      await tx
        .update(teams)
        .set({
          status: 'playing',
          startedAt: team.startedAt ?? now,
          version: sql`${teams.version} + 1`,
        })
        .where(eq(teams.id, teamId));

      const [stage1] = await tx
        .select({ id: stages.id })
        .from(stages)
        .where(and(eq(stages.missionId, missionId), eq(stages.position, 1)))
        .limit(1);

      if (stage1) {
        await tx
          .insert(teamStageState)
          .values({
            teamId,
            stageId: stage1.id,
            status: 'open',
            openedAt: now,
          })
          .onConflictDoNothing();
      }
    });
  }

  async setLockdown(missionId: string, lockdown: boolean): Promise<MissionRecord | null> {
    const [updated] = await this.db
      .update(missions)
      .set({ lockdown, version: sql`${missions.version} + 1` })
      .where(eq(missions.id, missionId))
      .returning();
    return updated ?? null;
  }

  async getTeamProgress(teamId: string) {
    const mission = await this.getLatestMission();
    if (!mission) return null;

    const [team] = await this.db
      .select({ id: teams.id, status: teams.status, finalScore: teams.finalScore })
      .from(teams)
      .where(eq(teams.id, teamId))
      .limit(1);
    if (!team) return null;

    const stageRows = await this.db
      .select({
        id: stages.id,
        position: stages.position,
        title: stages.title,
        objective: stages.objective,
        points: stages.points,
        status: teamStageState.status,
        openedAt: teamStageState.openedAt,
        solvedAt: teamStageState.solvedAt,
      })
      .from(stages)
      .leftJoin(
        teamStageState,
        and(eq(teamStageState.stageId, stages.id), eq(teamStageState.teamId, teamId)),
      )
      .where(eq(stages.missionId, mission.id))
      .orderBy(asc(stages.position));

    return { mission, team, stages: stageRows };
  }

  async cloneMission(sourceMissionId: string): Promise<MissionRecord> {
    return this.db.transaction(async (tx) => {
      const [src] = await tx
        .select()
        .from(missions)
        .where(eq(missions.id, sourceMissionId))
        .limit(1);
      if (!src) throw new Error('MISSION_NOT_FOUND');

      const [cloned] = await tx
        .insert(missions)
        .values({
          name: `${src.name} (Clone)`,
          status: 'draft',
          durationSeconds: src.durationSeconds,
          everWentLive: false,
          lockdown: false,
          resultsRevealed: false,
        })
        .returning();

      const srcStages = await tx
        .select()
        .from(stages)
        .where(eq(stages.missionId, sourceMissionId))
        .orderBy(asc(stages.position));

      for (const st of srcStages) {
        const [newStage] = await tx
          .insert(stages)
          .values({
            missionId: cloned!.id,
            position: st.position,
            title: st.title,
            objective: st.objective,
            points: st.points,
            timeBudgetSeconds: st.timeBudgetSeconds,
            unlockRequiresPrevious: st.unlockRequiresPrevious,
          })
          .returning();

        const srcEvidence = await tx
          .select()
          .from(evidenceItems)
          .where(eq(evidenceItems.stageId, st.id));
        if (srcEvidence.length > 0) {
          await tx.insert(evidenceItems).values(
            srcEvidence.map((e) => ({
              stageId: newStage!.id,
              kind: e.kind,
              title: e.title,
              body: e.body,
              roleVisibility: e.roleVisibility,
              integrity: e.integrity,
              clockNotice: e.clockNotice,
              position: e.position,
              status: e.status,
              seedVariantKey: e.seedVariantKey,
            })),
          );
        }

        const srcAnswers = await tx
          .select()
          .from(answerFields)
          .where(eq(answerFields.stageId, st.id));
        if (srcAnswers.length > 0) {
          await tx.insert(answerFields).values(
            srcAnswers.map((a) => ({
              stageId: newStage!.id,
              key: a.key,
              label: a.label,
              points: a.points,
              matchType: a.matchType,
              answerHmac: a.answerHmac,
              position: a.position,
            })),
          );
        }

        const srcHints = await tx.select().from(hints).where(eq(hints.stageId, st.id));
        if (srcHints.length > 0) {
          await tx.insert(hints).values(
            srcHints.map((h) => ({
              stageId: newStage!.id,
              level: h.level,
              text: h.text,
              costPoints: h.costPoints,
              cooldownSeconds: h.cooldownSeconds,
            })),
          );
        }
      }

      return cloned!;
    });
  }

  async resetRehearsal(missionId: string): Promise<void> {
    await this.db.transaction(async (tx) => {
      const stageRows = await tx
        .select({ id: stages.id })
        .from(stages)
        .where(eq(stages.missionId, missionId));
      const stageIds = stageRows.map((s) => s.id);

      if (stageIds.length > 0) {
        await tx.delete(teamStageState).where(inArray(teamStageState.stageId, stageIds));
        await tx.delete(hintUsage).where(inArray(hintUsage.stageId, stageIds));
        // Note: submissions and score_events are append-only in production;
        // reset-rehearsal clears team_stage_state, hint_usage, and resets teams & mission.
      }

      await tx.update(teams).set({
        status: 'forming',
        readyA: false,
        readyB: false,
        startedAt: null,
        endedAt: null,
        finalScore: 0,
        version: sql`${teams.version} + 1`,
      });

      await tx
        .update(missions)
        .set({
          status: 'draft',
          startedAt: null,
          endsAt: null,
          pausedAt: null,
          totalPausedSeconds: 0,
          lockdown: false,
          resultsRevealed: false,
          version: sql`${missions.version} + 1`,
        })
        .where(eq(missions.id, missionId));
    });
  }

  async runSchedulerTick(now: Date): Promise<{
    startedMissionIds: string[];
    endedMissionIds: string[];
  }> {
    return this.db.transaction(async (tx) => {
      // Non-blocking transaction-level advisory lock so only one instance acts per tick
      const lockRes = await tx.execute(
        sql`SELECT pg_try_advisory_xact_lock(948271001) AS locked`,
      );
      const locked = Boolean((lockRes.rows[0] as { locked?: boolean } | undefined)?.locked);
      if (!locked) {
        return { startedMissionIds: [], endedMissionIds: [] };
      }

      const dueToStart = await tx
        .select({ id: missions.id })
        .from(missions)
        .where(
          and(
            eq(missions.status, 'scheduled'),
            sql`${missions.scheduledStart} IS NOT NULL AND ${missions.scheduledStart} <= ${now}`,
          ),
        );

      const startedMissionIds: string[] = [];
      for (const m of dueToStart) {
        await this.transitionMissionInTx(tx, {
          missionId: m.id,
          to: 'live',
          now,
          actorId: null,
          actorRole: 'scheduler',
          ip: null,
        });
        startedMissionIds.push(m.id);
      }

      const dueToEnd = await tx
        .select({ id: missions.id })
        .from(missions)
        .where(
          and(
            eq(missions.status, 'live'),
            sql`${missions.endsAt} IS NOT NULL AND ${missions.endsAt} <= ${now}`,
          ),
        );

      const endedMissionIds: string[] = [];
      for (const m of dueToEnd) {
        await this.transitionMissionInTx(tx, {
          missionId: m.id,
          to: 'ended',
          now,
          actorId: null,
          actorRole: 'scheduler',
          ip: null,
        });
        endedMissionIds.push(m.id);
      }

      return { startedMissionIds, endedMissionIds };
    });
  }

  private async appendAuditInTx(
    tx: TxClient,
    input: {
      actorId: string | null;
      actorRole: string;
      action: string;
      targetType: string;
      targetId: string | null;
      meta: Record<string, unknown>;
      ip: string | null;
    },
  ): Promise<void> {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(948271002)`);

    const [last] = await tx
      .select({ hash: auditLog.hash })
      .from(auditLog)
      .orderBy(sql`${auditLog.id} DESC`)
      .limit(1);

    const prevHash = last?.hash ?? 'GENESIS';
    const hash = computeAuditHash(prevHash, {
      actorId: input.actorId,
      actorRole: input.actorRole,
      action: input.action,
      targetType: input.targetType,
      targetId: input.targetId,
      meta: input.meta,
    });

    await tx.insert(auditLog).values({
      actorId: input.actorId,
      actorRole: input.actorRole,
      action: input.action,
      targetType: input.targetType,
      targetId: input.targetId,
      meta: input.meta,
      ip: input.ip,
      prevHash,
      hash,
    });
  }
}

export async function unlockNextStageIfSolved(
  tx: TxClient,
  teamId: string,
  missionId: string,
  solvedPosition: number,
  now: Date,
): Promise<void> {
  if (solvedPosition >= 5) return;

  const [nextStage] = await tx
    .select({ id: stages.id })
    .from(stages)
    .where(and(eq(stages.missionId, missionId), eq(stages.position, solvedPosition + 1)))
    .limit(1);

  if (!nextStage) return;

  await tx
    .insert(teamStageState)
    .values({
      teamId,
      stageId: nextStage.id,
      status: 'open',
      openedAt: now,
    })
    .onConflictDoUpdate({
      target: [teamStageState.teamId, teamStageState.stageId],
      set: {
        status: 'open',
        openedAt: now,
      },
      where: eq(teamStageState.status, 'locked'),
    });
}

export async function submitStageInTx(params: {
  db: DbClient;
  missionId: string;
  teamId: string;
  userId: string;
  position: number;
  answers: Record<string, string>;
  idempotencyKey: string;
  pepper: string;
  now: Date;
}) {
  return params.db.transaction(async (tx) => {
    // 1. Idempotency replay guard
    const existingSub = await tx
      .select()
      .from(submissions)
      .where(and(eq(submissions.teamId, params.teamId), eq(submissions.idempotencyKey, params.idempotencyKey)))
      .limit(1);

    const [teamRow] = await tx
      .select({ id: teams.id, finalScore: teams.finalScore, status: teams.status })
      .from(teams)
      .where(eq(teams.id, params.teamId))
      .limit(1);
    if (!teamRow) throw new AppError(404, 'TEAM_NOT_FOUND', 'Team not found');

    const [stageRow] = await tx
      .select()
      .from(stages)
      .where(and(eq(stages.missionId, params.missionId), eq(stages.position, params.position)))
      .limit(1);
    if (!stageRow) throw new AppError(404, 'STAGE_NOT_FOUND', 'Stage not found');

    // Lock team_stage_state row for concurrency safety (two teammates submitting together)
    const lockedStates = await tx
      .select()
      .from(teamStageState)
      .where(and(eq(teamStageState.teamId, params.teamId), eq(teamStageState.stageId, stageRow.id)))
      .for('update');
    const stateRow = lockedStates[0];
    if (!stateRow || stateRow.status === 'locked') {
      throw new AppError(403, 'STAGE_LOCKED', 'Stage is locked');
    }

    if (existingSub.length > 0) {
      const sub = existingSub[0]!;
      return {
        stageSolved: stateRow.status === 'solved',
        pointsDelta: sub.pointsDelta,
        totalScore: teamRow.finalScore,
        wrongAttempts: stateRow.wrongAttempts,
        correctFieldKeys: sub.correctFields,
        incorrectFieldKeys: [],
        unlockedNextStage: stateRow.status === 'solved' && params.position < 5,
        idempotentReplay: true,
      };
    }

    const fields = await tx
      .select()
      .from(answerFields)
      .where(eq(answerFields.stageId, stageRow.id))
      .orderBy(asc(answerFields.position));

    // Find previously awarded field keys from prior submissions for this stage
    const priorSubs = await tx
      .select({ correctFields: submissions.correctFields })
      .from(submissions)
      .where(and(eq(submissions.teamId, params.teamId), eq(submissions.stageId, stageRow.id)));
    const alreadyCorrect = new Set<string>();
    for (const ps of priorSubs) {
      for (const k of ps.correctFields) alreadyCorrect.add(k);
    }

    const correctFieldKeys: string[] = [];
    const incorrectFieldKeys: string[] = [];
    const payloadHmac: Record<string, string> = {};
    let newPoints = 0;

    for (const f of fields) {
      const raw = params.answers[f.key] ?? '';
      const normHmac = hmacExactAnswer(raw, params.pepper);
      payloadHmac[f.key] = normHmac;

      const acceptedList = f.answerHmac;
      const matched = acceptedList.includes(normHmac);
      if (matched) {
        correctFieldKeys.push(f.key);
        if (!alreadyCorrect.has(f.key)) {
          alreadyCorrect.add(f.key);
          newPoints += f.points;
        }
      } else {
        incorrectFieldKeys.push(f.key);
      }
    }

    const allSolved = fields.length > 0 && alreadyCorrect.size >= fields.length;
    const wasAlreadySolved = stateRow.status === 'solved';

    // Ensure full stage bonus reaches stage.points when stage newly completes
    if (allSolved && !wasAlreadySolved) {
      const remainingToStageTotal = Math.max(0, stageRow.points - stateRow.pointsAwarded - newPoints);
      newPoints += remainingToStageTotal;
    }

    const isCorrect = incorrectFieldKeys.length === 0 && fields.length > 0;
    const [insertedSub] = await tx
      .insert(submissions)
      .values({
        teamId: params.teamId,
        userId: params.userId,
        stageId: stageRow.id,
        idempotencyKey: params.idempotencyKey,
        payloadHmac,
        correctFields: correctFieldKeys,
        isCorrect,
        pointsDelta: newPoints,
      })
      .returning({ id: submissions.id });

    let nextTotalScore = teamRow.finalScore;
    if (newPoints > 0) {
      await tx.insert(scoreEvents).values({
        teamId: params.teamId,
        stageId: stageRow.id,
        delta: newPoints,
        reason: allSolved ? 'stage_solve' : 'partial_credit',
        refId: insertedSub!.id,
      });

      const [updatedTeam] = await tx
        .update(teams)
        .set({
          finalScore: sql`${teams.finalScore} + ${newPoints}`,
        })
        .where(eq(teams.id, params.teamId))
        .returning({ finalScore: teams.finalScore });
      nextTotalScore = updatedTeam!.finalScore;
    }

    const nextWrong = isCorrect ? stateRow.wrongAttempts : stateRow.wrongAttempts + 1;
    await tx
      .update(teamStageState)
      .set({
        status: allSolved ? 'solved' : stateRow.status,
        solvedAt: allSolved && !stateRow.solvedAt ? params.now : stateRow.solvedAt,
        wrongAttempts: nextWrong,
        pointsAwarded: stateRow.pointsAwarded + newPoints,
        version: stateRow.version + 1,
      })
      .where(and(eq(teamStageState.teamId, params.teamId), eq(teamStageState.stageId, stageRow.id)));

    if (allSolved && !wasAlreadySolved) {
      await unlockNextStageIfSolved(tx, params.teamId, params.missionId, params.position, params.now);
    }

    return {
      stageSolved: allSolved,
      pointsDelta: newPoints,
      totalScore: nextTotalScore,
      wrongAttempts: nextWrong,
      correctFieldKeys,
      incorrectFieldKeys,
      unlockedNextStage: allSolved && !wasAlreadySolved && params.position < 5,
      idempotentReplay: false,
    };
  });
}

export async function purchaseHintInTx(params: {
  db: DbClient;
  missionId: string;
  teamId: string;
  position: number;
  level: number;
}) {
  return params.db.transaction(async (tx) => {
    const [stageRow] = await tx
      .select()
      .from(stages)
      .where(and(eq(stages.missionId, params.missionId), eq(stages.position, params.position)))
      .limit(1);
    if (!stageRow) throw new AppError(404, 'STAGE_NOT_FOUND', 'Stage not found');

    const [stateRow] = await tx
      .select()
      .from(teamStageState)
      .where(and(eq(teamStageState.teamId, params.teamId), eq(teamStageState.stageId, stageRow.id)))
      .limit(1);
    if (!stateRow || stateRow.status === 'locked') {
      throw new AppError(403, 'STAGE_LOCKED', 'Stage is locked');
    }

    const [hintRow] = await tx
      .select()
      .from(hints)
      .where(and(eq(hints.stageId, stageRow.id), eq(hints.level, params.level)))
      .limit(1);
    if (!hintRow) throw new AppError(404, 'HINT_NOT_FOUND', 'Hint not found');

    const existing = await tx
      .select()
      .from(hintUsage)
      .where(and(eq(hintUsage.teamId, params.teamId), eq(hintUsage.stageId, stageRow.id), eq(hintUsage.level, params.level)))
      .limit(1);

    const [teamRow] = await tx
      .select({ finalScore: teams.finalScore })
      .from(teams)
      .where(eq(teams.id, params.teamId))
      .limit(1);
    if (!teamRow) throw new AppError(404, 'TEAM_NOT_FOUND', 'Team not found');

    if (existing.length > 0) {
      return {
        level: hintRow.level,
        costPoints: 0,
        text: hintRow.text,
        alreadyUnlocked: true,
        totalScore: teamRow.finalScore,
      };
    }

    const [insertedUsage] = await tx
      .insert(hintUsage)
      .values({
        teamId: params.teamId,
        stageId: stageRow.id,
        level: hintRow.level,
        costPoints: hintRow.costPoints,
      })
      .returning({ id: hintUsage.id });

    let nextTotal = teamRow.finalScore;
    if (hintRow.costPoints > 0) {
      await tx.insert(scoreEvents).values({
        teamId: params.teamId,
        stageId: stageRow.id,
        delta: -hintRow.costPoints,
        reason: 'hint_penalty',
        refId: insertedUsage!.id,
      });
      const [updatedTeam] = await tx
        .update(teams)
        .set({ finalScore: sql`${teams.finalScore} - ${hintRow.costPoints}` })
        .where(eq(teams.id, params.teamId))
        .returning({ finalScore: teams.finalScore });
      nextTotal = updatedTeam!.finalScore;
    }

    return {
      level: hintRow.level,
      costPoints: hintRow.costPoints,
      text: hintRow.text,
      alreadyUnlocked: false,
      totalScore: nextTotal,
    };
  });
}

export async function submitExitCodeInTx(params: {
  db: DbClient;
  missionId: string;
  teamId: string;
  code: string;
  pepper: string;
  now: Date;
}) {
  return params.db.transaction(async (tx) => {
    const [mission] = await tx
      .select()
      .from(missions)
      .where(eq(missions.id, params.missionId))
      .limit(1);
    if (!mission) throw new AppError(404, 'MISSION_NOT_FOUND', 'Mission not found');

    const [teamRow] = await tx
      .select()
      .from(teams)
      .where(eq(teams.id, params.teamId))
      .for('update')
      .limit(1);
    if (!teamRow) throw new AppError(404, 'TEAM_NOT_FOUND', 'Team not found');

    const expectedHash = mission.exitCodeHmac;
    const submittedHash = hmacExactAnswer(normalizeAnswer(params.code), params.pepper);
    const accepted = Boolean(expectedHash && expectedHash === submittedHash);
    if (!accepted) {
      return { accepted: false, pointsDelta: 0, totalScore: teamRow.finalScore, finished: teamRow.status === 'finished' };
    }

    if (teamRow.status === 'finished') {
      return { accepted: true, pointsDelta: 0, totalScore: teamRow.finalScore, finished: true };
    }

    const bonus = 100;
    await tx.insert(scoreEvents).values({
      teamId: params.teamId,
      stageId: null,
      delta: bonus,
      reason: 'exit_code',
    });
    const [updated] = await tx
      .update(teams)
      .set({
        status: 'finished',
        endedAt: params.now,
        finalScore: sql`${teams.finalScore} + ${bonus}`,
      })
      .where(eq(teams.id, params.teamId))
      .returning({ finalScore: teams.finalScore });

    return {
      accepted: true,
      pointsDelta: bonus,
      totalScore: updated!.finalScore,
      finished: true,
    };
  });
}
