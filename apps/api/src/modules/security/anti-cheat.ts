import { and, gte, ne } from 'drizzle-orm';
import type { DbClient } from '@/db/index.js';
import { securityFlags, submissions } from '@/db/schema/index.js';

export async function detectSubmissionAnomalies(
  db: DbClient,
  input: {
    teamId: string;
    userId: string;
    stageId: string;
    payloadHash: string;
    isCorrect: boolean;
    stageOpenedAt: Date | null;
    ip: string;
    userAgent: string;
  },
): Promise<void> {
  const now = new Date();

  // 1. Impossible solve speed (< 15 seconds from stage open)
  if (input.isCorrect && input.stageOpenedAt) {
    const elapsedMs = now.getTime() - input.stageOpenedAt.getTime();
    if (elapsedMs < 15_000) {
      await db.insert(securityFlags).values({
        teamId: input.teamId,
        userId: input.userId,
        kind: 'impossible_solve_speed',
        severity: 'medium',
        meta: { stageId: input.stageId, elapsedMs },
      });
    }
  }

  // 2. Near-simultaneous submissions across different teams
  const windowStart = new Date(now.getTime() - (input.isCorrect ? 10_000 : 60_000));
  const recentOthers = await db
    .select({
      teamId: submissions.teamId,
      payloadHmac: submissions.payloadHmac,
      isCorrect: submissions.isCorrect,
    })
    .from(submissions)
    .where(
      and(
        ne(submissions.teamId, input.teamId),
        gte(submissions.createdAt, windowStart),
      ),
    )
    .limit(50);

  if (input.isCorrect) {
    const simultaneousCorrect = recentOthers.filter((r) => r.isCorrect);
    if (simultaneousCorrect.length > 0) {
      await db.insert(securityFlags).values({
        teamId: input.teamId,
        userId: input.userId,
        kind: 'simultaneous_correct_submission',
        severity: 'low',
        meta: { stageId: input.stageId, peerTeams: simultaneousCorrect.map((r) => r.teamId) },
      });
    }
  } else {
    const identicalWrong = recentOthers.filter(
      (r) => !r.isCorrect && JSON.stringify(r.payloadHmac) === input.payloadHash,
    );
    if (identicalWrong.length > 0) {
      await db.insert(securityFlags).values({
        teamId: input.teamId,
        userId: input.userId,
        kind: 'identical_wrong_answer_cluster',
        severity: 'medium',
        meta: { stageId: input.stageId, peerTeams: identicalWrong.map((r) => r.teamId) },
      });
    }
  }
}
