import { z } from 'zod';
import { userRoleSchema, whitelistedUserSchema } from '@/modules/auth/schema.js';
import { agentRoleSchema, teamStatusSchema } from '@/modules/teams/schema.js';

export const listUsersQuerySchema = z
  .object({
    q: z.string().trim().max(100).optional(),
    role: userRoleSchema.optional(),
    isActive: z
      .enum(['true', 'false'])
      .transform((v) => v === 'true')
      .optional(),
    disqualified: z
      .enum(['true', 'false'])
      .transform((v) => v === 'true')
      .optional(),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(25),
  })
  .strict();

export const listUsersResponseSchema = z.object({
  users: z.array(whitelistedUserSchema),
  total: z.number().int(),
  page: z.number().int(),
  limit: z.number().int(),
});

export const adminUpdateUserBodySchema = z
  .object({
    displayName: z.string().trim().min(2).max(100).optional(),
    rollNo: z.string().trim().min(1).max(64).nullable().optional(),
    role: userRoleSchema.optional(),
    isActive: z.boolean().optional(),
    disqualified: z.boolean().optional(),
  })
  .strict();

export const adminUserResponseSchema = z.object({
  user: whitelistedUserSchema,
});

export const csvImportQuerySchema = z
  .object({
    dry_run: z
      .enum(['true', 'false'])
      .default('true')
      .transform((v) => v === 'true'),
  })
  .strict();

export const csvImportBodySchema = z
  .object({
    csv: z.string().min(1),
  })
  .strict();

export const csvRowErrorSchema = z.object({
  row: z.number().int(),
  field: z.string(),
  message: z.string(),
});

export const csvImportReportSchema = z.object({
  dryRun: z.boolean(),
  valid: z.boolean(),
  totalRows: z.number().int(),
  validRows: z.number().int(),
  errors: z.array(csvRowErrorSchema),
  credentialsCsv: z.string().optional(),
  createdCount: z.number().int().optional(),
});

export const listTeamsQuerySchema = z
  .object({
    q: z.string().trim().max(100).optional(),
    status: teamStatusSchema.optional(),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(25),
  })
  .strict();

export const adminTeamMemberSchema = z.object({
  userId: z.string().uuid(),
  email: z.string().email(),
  displayName: z.string(),
  rollNo: z.string().nullable(),
  agentRole: agentRoleSchema,
  ready: z.boolean(),
});

export const adminTeamSummarySchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  inviteCode: z.string(),
  status: teamStatusSchema,
  readyA: z.boolean(),
  readyB: z.boolean(),
  finalScore: z.number().int(),
  startedAt: z.string().nullable(),
  endedAt: z.string().nullable(),
  members: z.array(adminTeamMemberSchema),
});

export const listTeamsResponseSchema = z.object({
  teams: z.array(adminTeamSummarySchema),
  total: z.number().int(),
  page: z.number().int(),
  limit: z.number().int(),
});

export const adminTeamResponseSchema = z.object({
  team: adminTeamSummarySchema,
});

export const teamIdParamsSchema = z
  .object({
    id: z.string().uuid(),
  })
  .strict();

export const mergeTeamParamsSchema = z
  .object({
    id: z.string().uuid(),
    otherId: z.string().uuid(),
  })
  .strict();

export const moveMemberBodySchema = z
  .object({
    userId: z.string().uuid(),
    targetTeamId: z.string().uuid(),
    agentRole: agentRoleSchema.optional(),
  })
  .strict();

export const okResponseSchema = z.object({
  ok: z.literal(true),
});
