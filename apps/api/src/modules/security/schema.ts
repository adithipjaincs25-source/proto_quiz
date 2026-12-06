import { z } from 'zod';

export const focusTelemetryBodySchema = z
  .object({
    lostFocus: z.boolean(),
    durationMs: z.number().int().min(0).max(3_600_000),
  })
  .strict();

export const flagsQuerySchema = z
  .object({
    severity: z.enum(['low', 'medium', 'high', 'critical']).optional(),
    unreviewedOnly: z
      .enum(['true', 'false'])
      .transform((v) => v === 'true')
      .optional(),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(50),
  })
  .strict();

export const flagIdParamsSchema = z
  .object({
    id: z.string().uuid(),
  })
  .strict();

export const reviewFlagBodySchema = z
  .object({
    action: z.enum(['reviewed', 'dismissed']),
    note: z.string().trim().max(500).optional(),
  })
  .strict();

export const flagItemSchema = z.object({
  id: z.string().uuid(),
  teamId: z.string().uuid().nullable(),
  userId: z.string().uuid().nullable(),
  kind: z.string(),
  severity: z.enum(['low', 'medium', 'high', 'critical']),
  meta: z.unknown(),
  createdAt: z.string(),
  reviewedBy: z.string().uuid().nullable(),
  reviewedAt: z.string().nullable(),
});

export const flagsListResponseSchema = z.object({
  flags: z.array(flagItemSchema),
  total: z.number().int(),
  page: z.number().int(),
  limit: z.number().int(),
});

export const auditVerifyResponseSchema = z.object({
  valid: z.boolean(),
  checkedCount: z.number().int(),
  brokenAtId: z.number().int().nullable(),
});

export const okResponseSchema = z.object({
  ok: z.literal(true),
});
