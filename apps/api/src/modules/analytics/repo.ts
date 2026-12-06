import { and, asc, count, desc, eq, gte, inArray, lte, ne, sql } from 'drizzle-orm';
import type { DbClient } from '@/db/index.js';
import {
  auditLog,
  hintUsage,
  missions,
  sessions,
  stages,
  submissions,
  teamMembers,
  teamNoteVersions,
  teams,
  teamStageState,
} from '@/db/schema/index.js';

export function computeCompositeLeaderboardScore(params: {
  finalScore: number;
  hintsUsed: number;
  elapsedSeconds: number;
}): number {
  const scorePart = Math.max(0, params.finalScore) * 10_000_000_000;
  const hintPart = Math.max(0, 9999 - Math.min(params.hintsUsed, 9999)) * 1_000_000;
  const timePart = Math.max(0, 999_999 - Math.min(params.elapsedSeconds, 999_999));
  return scorePart + hintPart + timePart;
}

export class AnalyticsRepo {
  constructor(private readonly db: DbClient) {}

  async getLatestMission() {
    const [m] = await this.db
      .select()
      .from(missions)
      .orderBy(desc(missions.createdAt))
      .limit(1);
    return m ?? null;
  }

  async getAllNonDisqualifiedTeamsWithStats() {
    const teamRows = await this.db
      .select()
      .from(teams)
      .where(ne(teams.status, 'disqualified'));

    const hintCounts = await this.db
      .select({
        teamId: hintUsage.teamId,
        cnt: count(),
      })
      .from(hintUsage)
      .groupBy(hintUsage.teamId);

    const hintMap = new Map(hintCounts.map((h) => [h.teamId, Number(h.cnt)]));

    return teamRows.map((t) => {
      const hintsUsed = hintMap.get(t.id) ?? 0;
      const elapsedSeconds =
        t.startedAt && t.endedAt
          ? Math.max(0, Math.round((t.endedAt.getTime() - t.startedAt.getTime()) / 1000))
          : t.startedAt
            ? Math.max(0, Math.round((Date.now() - t.startedAt.getTime()) / 1000))
            : 999_999;

      return {
        teamId: t.id,
        teamName: t.name,
        status: t.status,
        score: t.finalScore,
        hintsUsed,
        elapsedSeconds,
        composite: computeCompositeLeaderboardScore({
          finalScore: t.finalScore,
          hintsUsed,
          elapsedSeconds,
        }),
      };
    });
  }

  async getTeamsByIds(ids: string[]) {
    if (ids.length === 0) return [];
    return this.db.select().from(teams).where(inArray(teams.id, ids));
  }

  async getAdminProgress(page: number, limit: number) {
    const offset = (page - 1) * limit;
    const [teamRows, totalRows] = await Promise.all([
      this.db.select().from(teams).orderBy(asc(teams.name)).limit(limit).offset(offset),
      this.db.select({ value: count() }).from(teams),
    ]);

    const teamIds = teamRows.map((t) => t.id);
    if (teamIds.length === 0) {
      return { rows: [], total: Number(totalRows[0]?.value ?? 0) };
    }

    const [stageStates, hintCounts, lastSubs, members] = await Promise.all([
      this.db
        .select({
          teamId: teamStageState.teamId,
          position: stages.position,
          status: teamStageState.status,
          solvedAt: teamStageState.solvedAt,
          openedAt: teamStageState.openedAt,
        })
        .from(teamStageState)
        .innerJoin(stages, eq(stages.id, teamStageState.stageId))
        .where(inArray(teamStageState.teamId, teamIds)),
      this.db
        .select({ teamId: hintUsage.teamId, cnt: count() })
        .from(hintUsage)
        .where(inArray(hintUsage.teamId, teamIds))
        .groupBy(hintUsage.teamId),
      this.db
        .select({
          teamId: submissions.teamId,
          lastAt: sql<Date>`MAX(${submissions.createdAt})`,
        })
        .from(submissions)
        .where(inArray(submissions.teamId, teamIds))
        .groupBy(submissions.teamId),
      this.db
        .select({ teamId: teamMembers.teamId, userId: teamMembers.userId })
        .from(teamMembers)
        .where(inArray(teamMembers.teamId, teamIds)),
    ]);

    return {
      rows: teamRows.map((t) => {
        const tStates = stageStates.filter((s) => s.teamId === t.id);
        const solvedCount = tStates.filter((s) => s.status === 'solved').length;
        const openPositions = tStates
          .filter((s) => s.status === 'open')
          .map((s) => s.position);
        const currentStagePosition =
          openPositions.length > 0 ? Math.max(...openPositions) : solvedCount;
        const hintsUsed = Number(hintCounts.find((h) => h.teamId === t.id)?.cnt ?? 0);
        const lastSubAt = lastSubs.find((l) => l.teamId === t.id)?.lastAt ?? null;
        const memberIds = members.filter((m) => m.teamId === t.id).map((m) => m.userId);

        return {
          teamId: t.id,
          teamName: t.name,
          status: t.status,
          currentStagePosition,
          solvedCount,
          hintsUsed,
          finalScore: t.finalScore,
          lastActivityAt: lastSubAt ? new Date(lastSubAt).toISOString() : null,
          memberIds,
        };
      }),
      total: Number(totalRows[0]?.value ?? 0),
    };
  }

  async listSubmissions(filter: {
    teamId?: string | undefined;
    stageId?: string | undefined;
    isCorrect?: boolean | undefined;
    from?: string | undefined;
    to?: string | undefined;
    page: number;
    limit: number;
  }) {
    const conditions = [];
    if (filter.teamId) conditions.push(eq(submissions.teamId, filter.teamId));
    if (filter.stageId) conditions.push(eq(submissions.stageId, filter.stageId));
    if (filter.isCorrect !== undefined) conditions.push(eq(submissions.isCorrect, filter.isCorrect));
    if (filter.from) conditions.push(gte(submissions.createdAt, new Date(filter.from)));
    if (filter.to) conditions.push(lte(submissions.createdAt, new Date(filter.to)));

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
    const offset = (filter.page - 1) * filter.limit;

    const [rows, totalRows] = await Promise.all([
      this.db
        .select({
          id: submissions.id,
          teamId: submissions.teamId,
          teamName: teams.name,
          stageId: submissions.stageId,
          correctFields: submissions.correctFields,
          isCorrect: submissions.isCorrect,
          pointsDelta: submissions.pointsDelta,
          createdAt: submissions.createdAt,
        })
        .from(submissions)
        .innerJoin(teams, eq(teams.id, submissions.teamId))
        .where(whereClause)
        .orderBy(desc(submissions.createdAt))
        .limit(filter.limit)
        .offset(offset),
      this.db.select({ value: count() }).from(submissions).where(whereClause),
    ]);

    return {
      rows: rows.map((r) => ({
        ...r,
        createdAt: r.createdAt.toISOString(),
      })),
      total: Number(totalRows[0]?.value ?? 0),
    };
  }

  async getStageAnalytics(missionId: string) {
    const stageRows = await this.db
      .select()
      .from(stages)
      .where(eq(stages.missionId, missionId))
      .orderBy(asc(stages.position));

    const stageIds = stageRows.map((s) => s.id);
    if (stageIds.length === 0) return [];

    const [stateAggs, hintAggs] = await Promise.all([
      this.db
        .select({
          stageId: teamStageState.stageId,
          openedCount: sql<number>`COUNT(*) FILTER (WHERE ${teamStageState.openedAt} IS NOT NULL)`,
          solvedCount: sql<number>`COUNT(*) FILTER (WHERE ${teamStageState.status} = 'solved')`,
          wrongTotal: sql<number>`COALESCE(SUM(${teamStageState.wrongAttempts}), 0)`,
          meanSec: sql<number | null>`AVG(EXTRACT(EPOCH FROM (${teamStageState.solvedAt} - ${teamStageState.openedAt}))) FILTER (WHERE ${teamStageState.solvedAt} IS NOT NULL AND ${teamStageState.openedAt} IS NOT NULL)`,
          medianSec: sql<number | null>`PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY EXTRACT(EPOCH FROM (${teamStageState.solvedAt} - ${teamStageState.openedAt}))) FILTER (WHERE ${teamStageState.solvedAt} IS NOT NULL AND ${teamStageState.openedAt} IS NOT NULL)`,
        })
        .from(teamStageState)
        .where(inArray(teamStageState.stageId, stageIds))
        .groupBy(teamStageState.stageId),
      this.db
        .select({
          stageId: hintUsage.stageId,
          level: hintUsage.level,
          cnt: count(),
        })
        .from(hintUsage)
        .where(inArray(hintUsage.stageId, stageIds))
        .groupBy(hintUsage.stageId, hintUsage.level),
    ]);

    return stageRows.map((st) => {
      const agg = stateAggs.find((a) => a.stageId === st.id);
      const opened = Number(agg?.openedCount ?? 0);
      const solved = Number(agg?.solvedCount ?? 0);
      const hForStage = hintAggs.filter((h) => h.stageId === st.id);

      return {
        stageId: st.id,
        position: st.position,
        title: st.title,
        openedCount: opened,
        solvedCount: solved,
        solveRate: opened > 0 ? Number((solved / opened).toFixed(3)) : 0,
        meanSolveSeconds: agg?.meanSec !== null && agg?.meanSec !== undefined ? Math.round(Number(agg.meanSec)) : null,
        medianSolveSeconds: agg?.medianSec !== null && agg?.medianSec !== undefined ? Math.round(Number(agg.medianSec)) : null,
        wrongAttemptsTotal: Number(agg?.wrongTotal ?? 0),
        hintsByLevel: {
          level1: Number(hForStage.find((h) => h.level === 1)?.cnt ?? 0),
          level2: Number(hForStage.find((h) => h.level === 2)?.cnt ?? 0),
          level3: Number(hForStage.find((h) => h.level === 3)?.cnt ?? 0),
        },
      };
    });
  }

  async disqualifyTeam(teamId: string): Promise<string[] | null> {
    return this.db.transaction(async (tx) => {
      const [updated] = await tx
        .update(teams)
        .set({ status: 'disqualified', version: sql`${teams.version} + 1` })
        .where(eq(teams.id, teamId))
        .returning({ id: teams.id });
      if (!updated) return null;

      const members = await tx
        .select({ userId: teamMembers.userId })
        .from(teamMembers)
        .where(eq(teamMembers.teamId, teamId));
      const userIds = members.map((m) => m.userId);

      if (userIds.length > 0) {
        await tx
          .update(sessions)
          .set({ revokedAt: new Date() })
          .where(inArray(sessions.userId, userIds));
      }
      return userIds;
    });
  }

  async reinstateTeam(teamId: string): Promise<boolean> {
    const [updated] = await this.db
      .update(teams)
      .set({ status: 'playing', version: sql`${teams.version} + 1` })
      .where(and(eq(teams.id, teamId), eq(teams.status, 'disqualified')))
      .returning({ id: teams.id });
    return Boolean(updated);
  }

  async setMissionVisibilityFlags(
    missionId: string,
    patch: {
      resultsRevealed: boolean;
      liveBoardEnabled?: boolean | undefined;
      writeupPublic?: boolean | undefined;
    },
  ) {
    await this.db.update(missions).set(patch).where(eq(missions.id, missionId));
  }

  async listAuditLog(filter: {
    action?: string | undefined;
    actorId?: string | undefined;
    page: number;
    limit: number;
  }) {
    const conditions = [];
    if (filter.action) conditions.push(eq(auditLog.action, filter.action));
    if (filter.actorId) conditions.push(eq(auditLog.actorId, filter.actorId));
    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
    const offset = (filter.page - 1) * filter.limit;

    const [rows, totalRows] = await Promise.all([
      this.db
        .select()
        .from(auditLog)
        .where(whereClause)
        .orderBy(desc(auditLog.id))
        .limit(filter.limit)
        .offset(offset),
      this.db.select({ value: count() }).from(auditLog).where(whereClause),
    ]);

    return {
      entries: rows.map((r) => ({
        id: r.id,
        actorId: r.actorId,
        actorRole: r.actorRole,
        action: r.action,
        targetType: r.targetType,
        targetId: r.targetId,
        meta: r.meta,
        ip: r.ip,
        createdAt: r.createdAt.toISOString(),
      })),
      total: Number(totalRows[0]?.value ?? 0),
    };
  }

  async getTeamReplay(teamId: string) {
    const [team] = await this.db.select().from(teams).where(eq(teams.id, teamId)).limit(1);
    if (!team) return null;

    const [stageStates, subs, hintsUsed, noteVers] = await Promise.all([
      this.db
        .select({
          position: stages.position,
          openedAt: teamStageState.openedAt,
          solvedAt: teamStageState.solvedAt,
        })
        .from(teamStageState)
        .innerJoin(stages, eq(stages.id, teamStageState.stageId))
        .where(eq(teamStageState.teamId, teamId)),
      this.db.select().from(submissions).where(eq(submissions.teamId, teamId)),
      this.db.select().from(hintUsage).where(eq(hintUsage.teamId, teamId)),
      this.db.select().from(teamNoteVersions).where(eq(teamNoteVersions.teamId, teamId)),
    ]);

    const timeline: Array<{
      ts: string;
      kind: 'stage_open' | 'stage_solve' | 'submission' | 'hint' | 'note_version';
      detail: unknown;
    }> = [];

    for (const st of stageStates) {
      if (st.openedAt) {
        timeline.push({ ts: st.openedAt.toISOString(), kind: 'stage_open', detail: { position: st.position } });
      }
      if (st.solvedAt) {
        timeline.push({ ts: st.solvedAt.toISOString(), kind: 'stage_solve', detail: { position: st.position } });
      }
    }
    for (const s of subs) {
      timeline.push({
        ts: s.createdAt.toISOString(),
        kind: 'submission',
        detail: { stageId: s.stageId, isCorrect: s.isCorrect, correctFields: s.correctFields, pointsDelta: s.pointsDelta },
      });
    }
    for (const h of hintsUsed) {
      timeline.push({
        ts: h.createdAt.toISOString(),
        kind: 'hint',
        detail: { stageId: h.stageId, level: h.level, costPoints: h.costPoints },
      });
    }
    for (const n of noteVers) {
      timeline.push({
        ts: n.createdAt.toISOString(),
        kind: 'note_version',
        detail: { version: n.version, length: n.content.length },
      });
    }

    timeline.sort((a, b) => a.ts.localeCompare(b.ts));
    return { teamId: team.id, teamName: team.name, timeline };
  }

  async getTeamAchievementsData(teamId: string) {
    const [hintsRows, stageStates, subs] = await Promise.all([
      this.db.select().from(hintUsage).where(eq(hintUsage.teamId, teamId)),
      this.db
        .select({
          position: stages.position,
          status: teamStageState.status,
          wrongAttempts: teamStageState.wrongAttempts,
        })
        .from(teamStageState)
        .innerJoin(stages, eq(stages.id, teamStageState.stageId))
        .where(eq(teamStageState.teamId, teamId)),
      this.db.select().from(submissions).where(eq(submissions.teamId, teamId)),
    ]);

    return { hintsRows, stageStates, subs };
  }

  async appendAuditLog(input: {
    actorId: string;
    actorRole: string;
    action: string;
    targetType: string;
    targetId: string | null;
    meta: Record<string, unknown>;
    ip: string;
  }) {
    await this.db.transaction(async (tx) => {
      const [last] = await tx
        .select({ hash: auditLog.hash })
        .from(auditLog)
        .orderBy(sql`${auditLog.id} DESC`)
        .limit(1);

      const prevHash = last?.hash ?? 'GENESIS';
      const payload = JSON.stringify({
        actorId: input.actorId,
        actorRole: input.actorRole,
        action: input.action,
        targetType: input.targetType,
        targetId: input.targetId,
        meta: input.meta,
        prevHash,
      });
      const { createHash } = await import('node:crypto');
      const hash = createHash('sha256').update(payload).digest('hex');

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
    });
  }
}
