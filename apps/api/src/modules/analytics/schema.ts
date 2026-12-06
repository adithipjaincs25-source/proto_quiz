import { z } from 'zod';

export const leaderboardEntrySchema = z.object({
  rank: z.number().int(),
  teamId: z.string().uuid(),
  teamName: z.string(),
  score: z.number().int(),
  hintsUsed: z.number().int(),
  elapsedSeconds: z.number().int(),
});

export const leaderboardResponseSchema = z.object({
  frozen: z.boolean(),
  rankBand: z.string().optional(),
  totalTeams: z.number().int(),
  entries: z.array(leaderboardEntrySchema),
});

export const spectatorTokenResponseSchema = z.object({
  token: z.string(),
  expiresAt: z.string(),
});

export const spectatorQuerySchema = z
  .object({
    token: z.string().min(1),
  })
  .strict();

export const paginationQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(25),
  })
  .strict();

export const adminProgressResponseSchema = z.object({
  teams: z.array(
    z.object({
      teamId: z.string().uuid(),
      teamName: z.string(),
      status: z.string(),
      currentStagePosition: z.number().int(),
      solvedCount: z.number().int(),
      hintsUsed: z.number().int(),
      finalScore: z.number().int(),
      lastActivityAt: z.string().nullable(),
      onlineCount: z.number().int(),
    }),
  ),
  total: z.number().int(),
  page: z.number().int(),
  limit: z.number().int(),
});

export const submissionsFilterQuerySchema = z
  .object({
    teamId: z.string().uuid().optional(),
    stageId: z.string().uuid().optional(),
    isCorrect: z
      .enum(['true', 'false'])
      .transform((v) => v === 'true')
      .optional(),
    from: z.string().datetime().optional(),
    to: z.string().datetime().optional(),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(25),
  })
  .strict();

export const adminSubmissionsResponseSchema = z.object({
  submissions: z.array(
    z.object({
      id: z.string().uuid(),
      teamId: z.string().uuid(),
      teamName: z.string(),
      stageId: z.string().uuid(),
      correctFields: z.array(z.string()),
      isCorrect: z.boolean(),
      pointsDelta: z.number().int(),
      createdAt: z.string(),
    }),
  ),
  total: z.number().int(),
  page: z.number().int(),
  limit: z.number().int(),
});

export const analyticsResponseSchema = z.object({
  stages: z.array(
    z.object({
      stageId: z.string().uuid(),
      position: z.number().int(),
      title: z.string(),
      openedCount: z.number().int(),
      solvedCount: z.number().int(),
      solveRate: z.number(),
      meanSolveSeconds: z.number().nullable(),
      medianSolveSeconds: z.number().nullable(),
      wrongAttemptsTotal: z.number().int(),
      hintsByLevel: z.object({
        level1: z.number().int(),
        level2: z.number().int(),
        level3: z.number().int(),
      }),
    }),
  ),
});

export const disqualifyBodySchema = z
  .object({
    reason: z.string().trim().min(3).max(500),
  })
  .strict();

export const teamIdParamsSchema = z
  .object({
    id: z.string().uuid(),
  })
  .strict();

export const shortlistQuerySchema = z
  .object({
    top: z.coerce.number().int().min(1).max(200).default(10),
  })
  .strict();

export const shortlistResponseSchema = z.object({
  shortlist: z.array(leaderboardEntrySchema),
});

export const resultsRevealBodySchema = z
  .object({
    resultsRevealed: z.boolean(),
    liveBoardEnabled: z.boolean().optional(),
    writeupPublic: z.boolean().optional(),
  })
  .strict();

export const auditQuerySchema = z
  .object({
    action: z.string().trim().max(100).optional(),
    actorId: z.string().uuid().optional(),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(50),
  })
  .strict();

export const auditListResponseSchema = z.object({
  entries: z.array(
    z.object({
      id: z.number().int(),
      actorId: z.string().uuid().nullable(),
      actorRole: z.string(),
      action: z.string(),
      targetType: z.string(),
      targetId: z.string().nullable(),
      meta: z.unknown(),
      ip: z.string().nullable(),
      createdAt: z.string(),
    }),
  ),
  total: z.number().int(),
  page: z.number().int(),
  limit: z.number().int(),
});

export const replayResponseSchema = z.object({
  teamId: z.string().uuid(),
  teamName: z.string(),
  timeline: z.array(
    z.object({
      ts: z.string(),
      kind: z.enum(['stage_open', 'stage_solve', 'submission', 'hint', 'note_version']),
      detail: z.unknown(),
    }),
  ),
});

export const achievementsResponseSchema = z.object({
  badges: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      description: z.string(),
    }),
  ),
});

export const walkthroughResponseSchema = z.object({
  missionName: z.string(),
  exitCode: z.string(),
  stages: z.array(
    z.object({
      position: z.number().int(),
      title: z.string(),
      summary: z.string(),
      answers: z.record(z.string()),
    }),
  ),
});

export const okResponseSchema = z.object({
  ok: z.literal(true),
});
