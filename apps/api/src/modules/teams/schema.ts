import { z } from 'zod';

export const teamStatusSchema = z.enum([
  'forming',
  'ready',
  'playing',
  'finished',
  'disqualified',
]);

export const agentRoleSchema = z.enum(['agent1', 'agent2']);

export const teamNameSchema = z
  .string()
  .trim()
  .min(3, 'Team name must be at least 3 characters')
  .max(40, 'Team name must not exceed 40 characters')
  .regex(
    /^[a-zA-Z0-9 _-]+$/,
    'Team name may only contain letters, numbers, spaces, hyphens, and underscores',
  );

export const createTeamBodySchema = z
  .object({
    name: teamNameSchema,
  })
  .strict();

export const joinTeamBodySchema = z
  .object({
    code: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z0-9]{6}$/, 'Invite code must be 6 alphanumeric characters'),
  })
  .strict();

export const renameTeamBodySchema = z
  .object({
    name: teamNameSchema,
  })
  .strict();

export const whitelistedTeamMemberSchema = z.object({
  displayName: z.string(),
  agentRole: agentRoleSchema,
  ready: z.boolean(),
});

export const whitelistedTeamSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  inviteCode: z.string(),
  status: teamStatusSchema,
  readyA: z.boolean(),
  readyB: z.boolean(),
  swapPending: z.boolean(),
  finalScore: z.number().int(),
  members: z.array(whitelistedTeamMemberSchema),
});

export const teamResponseSchema = z.object({
  team: whitelistedTeamSchema,
});

export const swapRolesResponseSchema = z.object({
  status: z.enum(['pending', 'swapped']),
  team: whitelistedTeamSchema,
});

export const leaveTeamResponseSchema = z.object({
  ok: z.literal(true),
});

export type WhitelistedTeam = z.infer<typeof whitelistedTeamSchema>;
