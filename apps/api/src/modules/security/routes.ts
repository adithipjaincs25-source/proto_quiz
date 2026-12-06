import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { errorResponseSchema } from '@/lib/errors.js';
import { requireAuth, requireRole, requireTeamMember } from '@/plugins/auth.js';
import { SecurityRepo } from './repo.js';
import {
  auditVerifyResponseSchema,
  flagIdParamsSchema,
  flagsListResponseSchema,
  flagsQuerySchema,
  focusTelemetryBodySchema,
  okResponseSchema,
  reviewFlagBodySchema,
} from './schema.js';
import { SecurityService } from './service.js';

export async function securityRoutes(app: FastifyInstance): Promise<void> {
  const typedApp = app.withTypeProvider<ZodTypeProvider>();
  const service = new SecurityService(new SecurityRepo(app.db), app.db, app.redis);

  typedApp.post(
    '/telemetry/focus',
    {
      config: {
        authPolicy: { auth: 'authenticated', roles: ['participant'] },
        rateLimit: { max: 10, timeWindow: '1 minute' },
      },
      bodyLimit: 1024,
      preHandler: [requireAuth(), requireRole('participant'), requireTeamMember()],
      schema: {
        tags: ['Security'],
        summary: 'Soft focus-loss telemetry signal (never auto-penalizes)',
        body: focusTelemetryBodySchema,
        response: { 200: okResponseSchema },
      },
    },
    async (request, reply) => {
      await service.recordFocusTelemetry({
        teamId: request.team!.teamId,
        userId: request.auth!.userId,
        lostFocus: request.body.lostFocus,
        durationMs: request.body.durationMs,
      });
      return reply.status(200).send({ ok: true });
    },
  );

  typedApp.get(
    '/admin/flags',
    {
      config: { authPolicy: { auth: 'authenticated', roles: ['organizer', 'admin', 'judge'] } },
      preHandler: [requireAuth(), requireRole('organizer', 'admin', 'judge')],
      schema: {
        tags: ['Admin Security'],
        summary: 'List anti-cheat and security flags',
        querystring: flagsQuerySchema,
        response: { 200: flagsListResponseSchema },
      },
    },
    async (request, reply) => {
      const res = await service.listFlags(request.query);
      return reply.status(200).send(res);
    },
  );

  typedApp.post(
    '/admin/flags/:id/review',
    {
      config: { authPolicy: { auth: 'authenticated', roles: ['organizer', 'admin'] } },
      preHandler: [requireAuth(), requireRole('organizer', 'admin')],
      schema: {
        tags: ['Admin Security'],
        summary: 'Review or dismiss a security flag',
        params: flagIdParamsSchema,
        body: reviewFlagBodySchema,
        response: { 200: okResponseSchema, 404: errorResponseSchema },
      },
    },
    async (request, reply) => {
      await service.reviewFlag({
        flagId: request.params.id,
        reviewerId: request.auth!.userId,
        reviewerRole: request.auth!.role,
        ip: request.ip,
        action: request.body.action,
        note: request.body.note,
      });
      return reply.status(200).send({ ok: true });
    },
  );

  typedApp.get(
    '/admin/audit/verify',
    {
      config: { authPolicy: { auth: 'authenticated', roles: ['organizer', 'admin'] } },
      preHandler: [requireAuth(), requireRole('organizer', 'admin')],
      schema: {
        tags: ['Admin Security'],
        summary: 'Verify tamper-evident SHA-256 hash chain on audit_log',
        response: { 200: auditVerifyResponseSchema },
      },
    },
    async (_request, reply) => {
      const res = await service.verifyAudit();
      return reply.status(200).send(res);
    },
  );
}
