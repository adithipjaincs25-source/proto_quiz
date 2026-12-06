import { z } from 'zod';

export const aiCoachBodySchema = z
  .object({
    stage: z.number().int().min(1).max(5),
    question: z.string().trim().min(3).max(500),
  })
  .strict();

export const aiCoachResponseSchema = z.object({
  reply: z.string(),
  redacted: z.boolean(),
  remainingForStage: z.number().int(),
});

export const teamIdParamsSchema = z
  .object({
    teamId: z.string().uuid(),
  })
  .strict();

export const aiDebriefResponseSchema = z.object({
  teamId: z.string().uuid(),
  debrief: z.string(),
  cached: z.boolean(),
});

export const aiAnomaliesResponseSchema = z.object({
  summary: z.string(),
  flagCount: z.number().int(),
});
