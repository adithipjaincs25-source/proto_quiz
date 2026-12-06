import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import type { DbClient } from '@/db/index.js';
import {
  aiUsage,
  answerFields,
  evidenceItems,
  hintUsage,
  missions,
  securityFlags,
  stages,
  submissions,
  teams,
  teamStageState,
} from '@/db/schema/index.js';

export class AiRepo {
  constructor(private readonly db: DbClient) {}

  async getUnlockedStageContext(teamId: string, stagePosition: number) {
    const [row] = await this.db
      .select({
        missionId: missions.id,
        exitCodeHmac: missions.exitCodeHmac,
        stageId: stages.id,
        stageTitle: stages.title,
        objective: stages.objective,
      })
      .from(teamStageState)
      .innerJoin(stages, eq(stages.id, teamStageState.stageId))
      .innerJoin(missions, eq(missions.id, stages.missionId))
      .where(
        and(
          eq(teamStageState.teamId, teamId),
          eq(stages.position, stagePosition),
          inArray(teamStageState.status, ['open', 'solved']),
        ),
      )
      .orderBy(sql`${missions.createdAt} DESC`)
      .limit(1);

    if (!row) return null;

    const [evidence, fields] = await Promise.all([
      this.db
        .select({
          title: evidenceItems.title,
          kind: evidenceItems.kind,
          integrity: evidenceItems.integrity,
          clockNotice: evidenceItems.clockNotice,
          body: evidenceItems.body,
        })
        .from(evidenceItems)
        .where(
          and(eq(evidenceItems.stageId, row.stageId), eq(evidenceItems.status, 'published')),
        ),
      this.db
        .select({ answerHmac: answerFields.answerHmac })
        .from(answerFields)
        .where(eq(answerFields.stageId, row.stageId)),
    ]);

    const answerHmacs = new Set<string>();
    for (const f of fields) {
      for (const h of f.answerHmac) answerHmacs.add(h);
    }
    if (row.exitCodeHmac) answerHmacs.add(row.exitCodeHmac);

    return { ...row, evidence, answerHmacs };
  }

  async getTeamDebriefFacts(teamId: string) {
    const [team] = await this.db.select().from(teams).where(eq(teams.id, teamId)).limit(1);
    if (!team) return null;

    const [subs, hintsRows, stageStates] = await Promise.all([
      this.db
        .select({
          stageId: submissions.stageId,
          isCorrect: submissions.isCorrect,
          correctFields: submissions.correctFields,
          pointsDelta: submissions.pointsDelta,
        })
        .from(submissions)
        .where(eq(submissions.teamId, teamId)),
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
    ]);

    return {
      teamName: team.name,
      finalScore: team.finalScore,
      status: team.status,
      stageStates,
      hintsUsed: hintsRows.length,
      submissionCount: subs.length,
      correctSubmissions: subs.filter((s) => s.isCorrect).length,
    };
  }

  async getRecentSecurityFlags() {
    return this.db
      .select()
      .from(securityFlags)
      .orderBy(desc(securityFlags.createdAt))
      .limit(100);
  }

  async logAiUsage(input: {
    teamId: string | null;
    kind: string;
    tokensIn: number;
    tokensOut: number;
  }) {
    await this.db.insert(aiUsage).values(input);
  }
}
