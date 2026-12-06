import { z } from 'zod';

export const evidenceKindSchema = z.enum([
  'table',
  'log',
  'email',
  'chat',
  'file',
  'note',
  'image',
]);

export const roleVisibilitySchema = z.enum(['both', 'agent1', 'agent2']);
export const integrityBadgeSchema = z.enum(['verified', 'partial', 'failed', 'none']);
export const contentStatusSchema = z.enum(['draft', 'published']);
export const matchTypeSchema = z.enum(['exact', 'set', 'ordered_set']);

export const stagePositionParamsSchema = z
  .object({
    position: z.coerce.number().int().min(1).max(5),
  })
  .strict();

export const participantEvidenceItemSchema = z.object({
  id: z.string().uuid(),
  kind: evidenceKindSchema,
  title: z.string(),
  body: z.unknown(),
  roleVisibility: roleVisibilitySchema,
  integrity: integrityBadgeSchema,
  clockNotice: z.string().nullable(),
  position: z.number().int(),
  signedUrl: z.string().optional(),
});

export const stageEvidenceResponseSchema = z.object({
  stagePosition: z.number().int(),
  contentVersion: z.number().int(),
  items: z.array(participantEvidenceItemSchema),
});

export const fileParamsSchema = z
  .object({
    id: z.string().min(1).max(128).regex(/^[a-zA-Z0-9._-]+$/),
  })
  .strict();

export const fileQuerySchema = z
  .object({
    exp: z.coerce.number().int(),
    sig: z.string().regex(/^[a-f0-9]{64}$/),
  })
  .strict();

export const missionStageParamsSchema = z
  .object({
    missionId: z.string().uuid(),
    stageId: z.string().uuid(),
  })
  .strict();

export const evidenceIdParamsSchema = z
  .object({
    id: z.string().uuid(),
  })
  .strict();

export const stageIdParamsSchema = z
  .object({
    stageId: z.string().uuid(),
  })
  .strict();

export const createEvidenceBodySchema = z
  .object({
    kind: evidenceKindSchema,
    title: z.string().trim().min(1).max(200),
    body: z.record(z.unknown()),
    roleVisibility: roleVisibilitySchema.default('both'),
    integrity: integrityBadgeSchema.default('none'),
    clockNotice: z.string().trim().max(500).nullable().optional(),
    position: z.number().int().min(0),
    status: contentStatusSchema.default('draft'),
    seedVariantKey: z.string().trim().max(64).nullable().optional(),
  })
  .strict();

export const updateEvidenceBodySchema = z
  .object({
    kind: evidenceKindSchema.optional(),
    title: z.string().trim().min(1).max(200).optional(),
    body: z.record(z.unknown()).optional(),
    roleVisibility: roleVisibilitySchema.optional(),
    integrity: integrityBadgeSchema.optional(),
    clockNotice: z.string().trim().max(500).nullable().optional(),
    position: z.number().int().min(0).optional(),
    status: contentStatusSchema.optional(),
    seedVariantKey: z.string().trim().max(64).nullable().optional(),
  })
  .strict();

export const adminEvidenceItemSchema = z.object({
  id: z.string().uuid(),
  stageId: z.string().uuid(),
  kind: evidenceKindSchema,
  title: z.string(),
  body: z.unknown(),
  roleVisibility: roleVisibilitySchema,
  integrity: integrityBadgeSchema,
  clockNotice: z.string().nullable(),
  position: z.number().int(),
  version: z.number().int(),
  status: contentStatusSchema,
  seedVariantKey: z.string().nullable(),
});

export const adminEvidenceResponseSchema = z.object({
  item: adminEvidenceItemSchema,
});

export const reorderEvidenceBodySchema = z
  .object({
    orderedIds: z.array(z.string().uuid()).min(1),
  })
  .strict();

export const answerFieldInputSchema = z
  .object({
    key: z.string().trim().min(1).max(64),
    label: z.string().trim().min(1).max(200),
    points: z.number().int().min(0).max(5000),
    matchType: matchTypeSchema.default('exact'),
    answers: z.array(z.union([z.string().min(1), z.array(z.string().min(1)).min(1)])).min(1),
    position: z.number().int().min(0),
  })
  .strict();

export const upsertAnswerFieldsBodySchema = z
  .object({
    fields: z.array(answerFieldInputSchema).min(1),
  })
  .strict();

export const whitelistedAnswerFieldSchema = z.object({
  id: z.string().uuid(),
  key: z.string(),
  label: z.string(),
  points: z.number().int(),
  matchType: matchTypeSchema,
  position: z.number().int(),
  variantCount: z.number().int(),
});

export const upsertAnswerFieldsResponseSchema = z.object({
  fields: z.array(whitelistedAnswerFieldSchema),
});

export const addVariantsBodySchema = z
  .object({
    variants: z.array(z.union([z.string().min(1), z.array(z.string().min(1)).min(1)])).min(1),
  })
  .strict();

export const hintInputSchema = z
  .object({
    level: z.number().int().min(1).max(3),
    text: z.string().trim().min(1).max(1000),
    costPoints: z.number().int().min(0).max(1000),
    cooldownSeconds: z.number().int().min(0).max(1800).default(0),
  })
  .strict();

export const upsertHintsBodySchema = z
  .object({
    hints: z.array(hintInputSchema).min(1).max(3),
  })
  .strict();

export const setExitCodeBodySchema = z
  .object({
    exitCode: z.string().trim().min(2).max(64),
  })
  .strict();

export const publishContentBodySchema = z
  .object({
    missionId: z.string().uuid(),
  })
  .strict();

export const rollbackParamsSchema = z
  .object({
    version: z.coerce.number().int().min(1),
  })
  .strict();

export const publishResponseSchema = z.object({
  missionId: z.string().uuid(),
  contentVersion: z.number().int(),
});

export const okResponseSchema = z.object({
  ok: z.literal(true),
});
