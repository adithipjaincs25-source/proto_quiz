import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { errorResponseSchema } from '@/lib/errors.js';
import { EventBus } from '@/lib/events.js';
import { requireAuth, requireRole, requireTeamMember } from '@/plugins/auth.js';
import { TeamsRepo } from './repo.js';
import {
  createTeamBodySchema,
  joinTeamBodySchema,
  leaveTeamResponseSchema,
  renameTeamBodySchema,
  swapRolesResponseSchema,
  teamResponseSchema,
} from './schema.js';
import { TeamsService } from './service.js';

export async function teamsRoutes(app: FastifyInstance): Promise<void> {
  const typedApp = app.withTypeProvider<ZodTypeProvider>();
  const service = new TeamsService(new TeamsRepo(app.db), new EventBus(app.redis));

  typedApp.post(
    '/teams',
    {
      config: { authPolicy: { auth: 'authenticated', roles: ['participant'] } },
      preHandler: [requireAuth(), requireRole('participant')],
      schema: {
        tags: ['Teams'],
        summary: 'Create a 2-agent team (caller becomes agent1)',
        body: createTeamBodySchema,
        response: {
          201: teamResponseSchema,
          400: errorResponseSchema,
          409: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const team = await service.createTeam(request.auth!.userId, request.body.name);
      return reply.status(201).send({ team });
    },
  );

  typedApp.post(
    '/teams/join',
    {
      config: { authPolicy: { auth: 'authenticated', roles: ['participant'] } },
      preHandler: [requireAuth(), requireRole('participant')],
      schema: {
        tags: ['Teams'],
        summary: 'Join a team by 6-char invite code (atomic max-2 cap)',
        body: joinTeamBodySchema,
        response: {
          200: teamResponseSchema,
          404: errorResponseSchema,
          409: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const team = await service.joinTeam(request.auth!.userId, request.body.code);
      return reply.status(200).send({ team });
    },
  );

  typedApp.post(
    '/teams/leave',
    {
      config: { allowEmptyBody: true, authPolicy: { auth: 'authenticated', roles: ['participant'] } },
      preHandler: [requireAuth(), requireRole('participant'), requireTeamMember()],
      schema: {
        tags: ['Teams'],
        summary: 'Leave current team before mission start',
        response: {
          200: leaveTeamResponseSchema,
          403: errorResponseSchema,
          409: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      await service.leaveTeam(request.team!.teamId, request.auth!.userId);
      return reply.status(200).send({ ok: true });
    },
  );

  typedApp.patch(
    '/teams/me',
    {
      config: { authPolicy: { auth: 'authenticated', roles: ['participant'] } },
      preHandler: [requireAuth(), requireRole('participant'), requireTeamMember()],
      schema: {
        tags: ['Teams'],
        summary: 'Rename current team',
        body: renameTeamBodySchema,
        response: {
          200: teamResponseSchema,
          400: errorResponseSchema,
          409: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const team = await service.renameTeam(request.team!.teamId, request.body.name);
      return reply.status(200).send({ team });
    },
  );

  typedApp.post(
    '/teams/me/swap-roles',
    {
      config: { allowEmptyBody: true, authPolicy: { auth: 'authenticated', roles: ['participant'] } },
      preHandler: [requireAuth(), requireRole('participant'), requireTeamMember()],
      schema: {
        tags: ['Teams'],
        summary: 'Request or confirm agent1/agent2 role swap',
        response: {
          200: swapRolesResponseSchema,
          409: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const result = await service.swapRoles(request.team!.teamId, request.auth!.userId);
      return reply.status(200).send(result);
    },
  );

  typedApp.post(
    '/teams/me/ready',
    {
      config: { allowEmptyBody: true, authPolicy: { auth: 'authenticated', roles: ['participant'] } },
      preHandler: [requireAuth(), requireRole('participant'), requireTeamMember()],
      schema: {
        tags: ['Teams'],
        summary: 'Toggle current agent ready state',
        response: {
          200: teamResponseSchema,
          409: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const team = await service.toggleReady(request.team!.teamId, request.team!.agentRole);
      return reply.status(200).send({ team });
    },
  );

  typedApp.get(
    '/teams/me',
    {
      config: {
        authPolicy: {
          auth: 'authenticated',
          roles: ['participant'],
          allowDisqualified: true,
        },
      },
      preHandler: [
        requireAuth({ allowDisqualified: true }),
        requireRole('participant'),
        requireTeamMember({ allowDisqualified: true }),
      ],
      schema: {
        tags: ['Teams'],
        summary: 'Get current team details and members',
        response: {
          200: teamResponseSchema,
          403: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const team = await service.getMyTeam(request.team!.teamId);
      return reply.status(200).send({ team });
    },
  );
}
