import { z } from 'zod';

export const healthzResponseSchema = z.object({
  status: z.literal('ok'),
  uptimeSeconds: z.number(),
  timestamp: z.string(),
});

export const dependencyStatusSchema = z.enum(['ok', 'down']);

export const readyzResponseSchema = z.object({
  status: z.enum(['ready', 'not_ready']),
  checks: z.object({
    postgres: dependencyStatusSchema,
    redis: dependencyStatusSchema,
  }),
  timestamp: z.string(),
});

export type HealthzResponse = z.infer<typeof healthzResponseSchema>;
export type ReadyzResponse = z.infer<typeof readyzResponseSchema>;
