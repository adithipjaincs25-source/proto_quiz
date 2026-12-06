import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { errorResponseSchema } from '@/lib/errors.js';
import { adminUserIdParamsSchema } from '@/modules/auth/schema.js';
import { requireAuth, requireRole } from '@/plugins/auth.js';
import { AdminRepo } from './repo.js';
import {
  adminTeamResponseSchema,
  adminUpdateUserBodySchema,
  adminUserResponseSchema,
  csvImportBodySchema,
  csvImportQuerySchema,
  csvImportReportSchema,
  listTeamsQuerySchema,
  listTeamsResponseSchema,
  listUsersQuerySchema,
  listUsersResponseSchema,
  mergeTeamParamsSchema,
  moveMemberBodySchema,
  okResponseSchema,
  teamIdParamsSchema,
} from './schema.js';
import { AdminService } from './service.js';

export async function adminRoutes(app: FastifyInstance): Promise<void> {
  const typedApp = app.withTypeProvider<ZodTypeProvider>();
  const service = new AdminService(new AdminRepo(app.db), app.redis);

  typedApp.get(
    '/admin/users',
    {
      config: { authPolicy: { auth: 'authenticated', roles: ['organizer', 'admin', 'judge'] } },
      preHandler: [requireAuth(), requireRole('organizer', 'admin', 'judge')],
      schema: {
        tags: ['Admin'],
        summary: 'Search and filter users (organizer/admin/judge)',
        querystring: listUsersQuerySchema,
        response: { 200: listUsersResponseSchema },
      },
    },
    async (request, reply) => {
      const res = await service.listUsers(request.query);
      return reply.status(200).send(res);
    },
  );

  typedApp.patch(
    '/admin/users/:id',
    {
      config: { authPolicy: { auth: 'authenticated', roles: ['organizer', 'admin'] } },
      preHandler: [requireAuth(), requireRole('organizer', 'admin')],
      schema: {
        tags: ['Admin'],
        summary: 'Edit or deactivate/disqualify a user',
        params: adminUserIdParamsSchema,
        body: adminUpdateUserBodySchema,
        response: { 200: adminUserResponseSchema, 404: errorResponseSchema },
      },
    },
    async (request, reply) => {
      const user = await service.updateUser({
        actorId: request.auth!.userId,
        actorRole: request.auth!.role,
        ip: request.ip,
        targetUserId: request.params.id,
        patch: request.body,
      });
      return reply.status(200).send({ user });
    },
  );

  typedApp.delete(
    '/admin/users/:id',
    {
      config: { authPolicy: { auth: 'authenticated', roles: ['organizer', 'admin'] } },
      preHandler: [requireAuth(), requireRole('organizer', 'admin')],
      schema: {
        tags: ['Admin'],
        summary: 'Soft-delete a user (deactivates and revokes sessions)',
        params: adminUserIdParamsSchema,
        response: { 200: okResponseSchema, 404: errorResponseSchema },
      },
    },
    async (request, reply) => {
      await service.softDeleteUser({
        actorId: request.auth!.userId,
        actorRole: request.auth!.role,
        ip: request.ip,
        targetUserId: request.params.id,
      });
      return reply.status(200).send({ ok: true });
    },
  );

  typedApp.post(
    '/admin/import/users',
    {
      config: { authPolicy: { auth: 'authenticated', roles: ['organizer', 'admin'] } },
      preHandler: [requireAuth(), requireRole('organizer', 'admin')],
      schema: {
        tags: ['Admin'],
        summary: 'Bulk import users via CSV (dry_run or atomic commit)',
        querystring: csvImportQuerySchema,
        body: csvImportBodySchema,
        response: { 200: csvImportReportSchema, 400: errorResponseSchema },
      },
    },
    async (request, reply) => {
      const report = await service.importUsersCsv({
        actorId: request.auth!.userId,
        actorRole: request.auth!.role,
        ip: request.ip,
        csv: request.body.csv,
        dryRun: request.query.dry_run,
      });
      return reply.status(200).send(report);
    },
  );

  typedApp.post(
    '/admin/import/teams',
    {
      config: { authPolicy: { auth: 'authenticated', roles: ['organizer', 'admin'] } },
      preHandler: [requireAuth(), requireRole('organizer', 'admin')],
      schema: {
        tags: ['Admin'],
        summary: 'Bulk import teams via CSV (dry_run or atomic commit)',
        querystring: csvImportQuerySchema,
        body: csvImportBodySchema,
        response: { 200: csvImportReportSchema, 400: errorResponseSchema },
      },
    },
    async (request, reply) => {
      const report = await service.importTeamsCsv({
        actorId: request.auth!.userId,
        actorRole: request.auth!.role,
        ip: request.ip,
        csv: request.body.csv,
        dryRun: request.query.dry_run,
      });
      return reply.status(200).send(report);
    },
  );

  typedApp.get(
    '/admin/teams',
    {
      config: { authPolicy: { auth: 'authenticated', roles: ['organizer', 'admin', 'judge'] } },
      preHandler: [requireAuth(), requireRole('organizer', 'admin', 'judge')],
      schema: {
        tags: ['Admin'],
        summary: 'List all teams and members (organizer/admin/judge)',
        querystring: listTeamsQuerySchema,
        response: { 200: listTeamsResponseSchema },
      },
    },
    async (request, reply) => {
      const res = await service.listTeams(request.query);
      return reply.status(200).send(res);
    },
  );

  typedApp.get(
    '/admin/teams/:id',
    {
      config: { authPolicy: { auth: 'authenticated', roles: ['organizer', 'admin', 'judge'] } },
      preHandler: [requireAuth(), requireRole('organizer', 'admin', 'judge')],
      schema: {
        tags: ['Admin'],
        summary: 'Read-only team detail (organizer/admin/judge)',
        params: teamIdParamsSchema,
        response: { 200: adminTeamResponseSchema, 404: errorResponseSchema },
      },
    },
    async (request, reply) => {
      const team = await service.getTeam(request.params.id);
      return reply.status(200).send({ team });
    },
  );

  typedApp.post(
    '/admin/teams/:id/merge-into/:otherId',
    {
      config: { allowEmptyBody: true, authPolicy: { auth: 'authenticated', roles: ['organizer', 'admin'] } },
      preHandler: [requireAuth(), requireRole('organizer', 'admin')],
      schema: {
        tags: ['Admin'],
        summary: 'Merge source team into target team',
        params: mergeTeamParamsSchema,
        response: { 200: okResponseSchema, 404: errorResponseSchema, 409: errorResponseSchema },
      },
    },
    async (request, reply) => {
      await service.mergeTeams({
        actorId: request.auth!.userId,
        actorRole: request.auth!.role,
        ip: request.ip,
        sourceId: request.params.id,
        targetId: request.params.otherId,
      });
      return reply.status(200).send({ ok: true });
    },
  );

  typedApp.post(
    '/admin/teams/:id/move-member',
    {
      config: { authPolicy: { auth: 'authenticated', roles: ['organizer', 'admin'] } },
      preHandler: [requireAuth(), requireRole('organizer', 'admin')],
      schema: {
        tags: ['Admin'],
        summary: 'Move a member from this team to another team',
        params: teamIdParamsSchema,
        body: moveMemberBodySchema,
        response: { 200: okResponseSchema, 404: errorResponseSchema, 409: errorResponseSchema },
      },
    },
    async (request, reply) => {
      await service.moveMember({
        actorId: request.auth!.userId,
        actorRole: request.auth!.role,
        ip: request.ip,
        sourceTeamId: request.params.id,
        userId: request.body.userId,
        targetTeamId: request.body.targetTeamId,
        agentRole: request.body.agentRole,
      });
      return reply.status(200).send({ ok: true });
    },
  );

  typedApp.post(
    '/admin/teams/:id/disband',
    {
      config: { allowEmptyBody: true, authPolicy: { auth: 'authenticated', roles: ['organizer', 'admin'] } },
      preHandler: [requireAuth(), requireRole('organizer', 'admin')],
      schema: {
        tags: ['Admin'],
        summary: 'Disband a non-live team',
        params: teamIdParamsSchema,
        response: { 200: okResponseSchema, 404: errorResponseSchema, 409: errorResponseSchema },
      },
    },
    async (request, reply) => {
      await service.disbandTeam({
        actorId: request.auth!.userId,
        actorRole: request.auth!.role,
        ip: request.ip,
        teamId: request.params.id,
      });
      return reply.status(200).send({ ok: true });
    },
  );

  typedApp.post(
    '/admin/teams/:id/force-ready',
    {
      config: { allowEmptyBody: true, authPolicy: { auth: 'authenticated', roles: ['organizer', 'admin'] } },
      preHandler: [requireAuth(), requireRole('organizer', 'admin')],
      schema: {
        tags: ['Admin'],
        summary: 'Force a 2-member team into ready state',
        params: teamIdParamsSchema,
        response: { 200: okResponseSchema, 404: errorResponseSchema, 409: errorResponseSchema },
      },
    },
    async (request, reply) => {
      await service.forceReadyTeam({
        actorId: request.auth!.userId,
        actorRole: request.auth!.role,
        ip: request.ip,
        teamId: request.params.id,
      });
      return reply.status(200).send({ ok: true });
    },
  );
}
