import { z } from 'zod';

export const missionStatusSchema = z.enum([
  'draft',
  'scheduled',
  'live',
  'paused',
  'ended',
  'frozen',
]);

export type MissionStatus = z.infer<typeof missionStatusSchema>;

export const stageInputSchema = z
  .object({
    position: z.number().int().min(1).max(5),
    title: z.string().trim().min(2).max(120),
    objective: z.string().trim().min(2).max(1000),
    points: z.number().int().min(0).max(10000),
    timeBudgetSeconds: z.number().int().min(30).max(7200),
    unlockRequiresPrevious: z.boolean().default(true),
  })
  .strict();

export const createMissionBodySchema = z
  .object({
    name: z.string().trim().min(3).max(120),
    durationSeconds: z.number().int().min(60).max(14400).default(2700),
    scheduledStart: z.string().datetime().optional(),
    stages: z.array(stageInputSchema).max(5).optional(),
  })
  .strict();

export const updateMissionBodySchema = z
  .object({
    name: z.string().trim().min(3).max(120).optional(),
    durationSeconds: z.number().int().min(60).max(14400).optional(),
    scheduledStart: z.string().datetime().nullable().optional(),
    resultsRevealed: z.boolean().optional(),
  })
  .strict();

export const upsertStagesBodySchema = z
  .object({
    stages: z.array(stageInputSchema).min(1).max(5),
  })
  .strict();

export const transitionMissionBodySchema = z
  .object({
    to: missionStatusSchema,
  })
  .strict();

export const lockdownBodySchema = z
  .object({
    lockdown: z.boolean(),
  })
  .strict();

export const resetRehearsalBodySchema = z
  .object({
    confirm: z.string().optional(),
  })
  .strict();

export const missionIdParamsSchema = z
  .object({
    id: z.string().uuid(),
  })
  .strict();

export const missionTeamParamsSchema = z
  .object({
    id: z.string().uuid(),
    teamId: z.string().uuid(),
  })
  .strict();

export const timeResponseSchema = z.object({
  serverNowMs: z.number().int(),
});

export const publicMissionResponseSchema = z.object({
  mission: z
    .object({
      id: z.string().uuid(),
      name: z.string(),
      status: missionStatusSchema,
      scheduledStart: z.string().nullable(),
      serverNowMs: z.number().int(),
    })
    .nullable(),
});

export const adminMissionSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  status: missionStatusSchema,
  scheduledStart: z.string().nullable(),
  startedAt: z.string().nullable(),
  endsAt: z.string().nullable(),
  pausedAt: z.string().nullable(),
  totalPausedSeconds: z.number().int(),
  durationSeconds: z.number().int(),
  everWentLive: z.boolean(),
  lockdown: z.boolean(),
  resultsRevealed: z.boolean(),
  version: z.number().int(),
});

export const adminMissionResponseSchema = z.object({
  mission: adminMissionSchema,
});

export const progressStageSchema = z.object({
  id: z.string().uuid(),
  position: z.number().int(),
  title: z.string(),
  objective: z.string(),
  points: z.number().int(),
  status: z.enum(['locked', 'open', 'solved']),
  openedAt: z.string().nullable(),
  solvedAt: z.string().nullable(),
});

export const myProgressResponseSchema = z.object({
  mission: z.object({
    id: z.string().uuid(),
    name: z.string(),
    status: missionStatusSchema,
    endsAt: z.string().nullable(),
    pausedAt: z.string().nullable(),
    lockdown: z.boolean(),
    serverNowMs: z.number().int(),
  }),
  team: z.object({
    id: z.string().uuid(),
    status: z.string(),
    finalScore: z.number().int(),
  }),
  stages: z.array(progressStageSchema),
  exitCodeUnlocked: z.boolean(),
});

export const okResponseSchema = z.object({
  ok: z.literal(true),
});

export const stagePositionParamsSchema = z.object({
  position: z.coerce.number().int().min(1).max(5),
});

export const hintParamsSchema = z.object({
  position: z.coerce.number().int().min(1).max(5),
  level: z.coerce.number().int().min(1).max(3),
});

export const submitStageBodySchema = z.object({
  answers: z.record(z.string().max(500)).default({}),
  idempotencyKey: z.string().min(8).max(128).optional(),
});

export const submitStageResponseSchema = z.object({
  stageSolved: z.boolean(),
  pointsDelta: z.number().int(),
  totalScore: z.number().int(),
  wrongAttempts: z.number().int(),
  correctFieldKeys: z.array(z.string()),
  incorrectFieldKeys: z.array(z.string()),
  unlockedNextStage: z.boolean(),
  idempotentReplay: z.boolean(),
});

export const purchaseHintResponseSchema = z.object({
  level: z.number().int(),
  costPoints: z.number().int(),
  text: z.string(),
  alreadyUnlocked: z.boolean(),
  totalScore: z.number().int(),
});

export const submitExitCodeBodySchema = z.object({
  code: z.string().min(1).max(128),
});

export const submitExitCodeResponseSchema = z.object({
  accepted: z.boolean(),
  pointsDelta: z.number().int(),
  totalScore: z.number().int(),
  finished: z.boolean(),
});
