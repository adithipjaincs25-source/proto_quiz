import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { errorResponseSchema } from '@/lib/errors.js';
import { EventBus } from '@/lib/events.js';
import { requireAuth, requireRole, requireTeamMember } from '@/plugins/auth.js';
import { MissionRepo } from './repo.js';
import {
  adminMissionResponseSchema,
  createMissionBodySchema,
  hintParamsSchema,
  lockdownBodySchema,
  missionIdParamsSchema,
  missionTeamParamsSchema,
  myProgressResponseSchema,
  okResponseSchema,
  publicMissionResponseSchema,
  purchaseHintResponseSchema,
  resetRehearsalBodySchema,
  stagePositionParamsSchema,
  submitExitCodeBodySchema,
  submitExitCodeResponseSchema,
  submitStageBodySchema,
  submitStageResponseSchema,
  timeResponseSchema,
  transitionMissionBodySchema,
  updateMissionBodySchema,
  upsertStagesBodySchema,
} from './schema.js';
import { MissionService } from './service.js';

export async function missionRoutes(app: FastifyInstance): Promise<void> {
  const typedApp = app.withTypeProvider<ZodTypeProvider>();
  const service = new MissionService(
    new MissionRepo(app.db),
    app.redis,
    new EventBus(app.redis),
  );

  typedApp.get(
    '/time',
    {
      config: { authPolicy: { auth: 'public' } },
      schema: {
        tags: ['Mission'],
        summary: 'Server authoritative UTC time in milliseconds',
        response: { 200: timeResponseSchema },
      },
    },
    async (_request, reply) => {
      return reply.status(200).send({ serverNowMs: Date.now() });
    },
  );

  typedApp.get(
    '/mission/public',
    {
      config: { authPolicy: { auth: 'public' } },
      schema: {
        tags: ['Mission'],
        summary: 'Public mission status and scheduled start time',
        response: { 200: publicMissionResponseSchema },
      },
    },
    async (_request, reply) => {
      const mission = await service.getPublicMission();
      return reply.status(200).send({ mission });
    },
  );

  typedApp.get(
    '/me/progress',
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
        tags: ['Mission'],
        summary: 'Resume endpoint: returns mission state, timer, and stage progress',
        response: { 200: myProgressResponseSchema, 404: errorResponseSchema },
      },
    },
    async (request, reply) => {
      const progress = await service.getMyProgress(request.team!.teamId);
      return reply.status(200).send(progress);
    },
  );

  typedApp.post(
    '/admin/missions',
    {
      config: { authPolicy: { auth: 'authenticated', roles: ['organizer', 'admin'] } },
      preHandler: [requireAuth(), requireRole('organizer', 'admin')],
      schema: {
        tags: ['Admin Mission'],
        summary: 'Create a mission with optional stages',
        body: createMissionBodySchema,
        response: { 201: adminMissionResponseSchema },
      },
    },
    async (request, reply) => {
      const mission = await service.createMission(request.body);
      return reply.status(201).send({ mission });
    },
  );

  typedApp.patch(
    '/admin/missions/:id',
    {
      config: { authPolicy: { auth: 'authenticated', roles: ['organizer', 'admin'] } },
      preHandler: [requireAuth(), requireRole('organizer', 'admin')],
      schema: {
        tags: ['Admin Mission'],
        summary: 'Update mission configuration',
        params: missionIdParamsSchema,
        body: updateMissionBodySchema,
        response: { 200: adminMissionResponseSchema, 404: errorResponseSchema },
      },
    },
    async (request, reply) => {
      const mission = await service.updateMission(request.params.id, request.body);
      return reply.status(200).send({ mission });
    },
  );

  typedApp.put(
    '/admin/missions/:id/stages',
    {
      config: { authPolicy: { auth: 'authenticated', roles: ['organizer', 'admin'] } },
      preHandler: [requireAuth(), requireRole('organizer', 'admin')],
      schema: {
        tags: ['Admin Mission'],
        summary: 'Upsert mission stages (positions 1..5)',
        params: missionIdParamsSchema,
        body: upsertStagesBodySchema,
        response: { 200: okResponseSchema, 404: errorResponseSchema },
      },
    },
    async (request, reply) => {
      await service.upsertStages(request.params.id, request.body.stages);
      return reply.status(200).send({ ok: true });
    },
  );

  typedApp.post(
    '/admin/missions/:id/transition',
    {
      config: { authPolicy: { auth: 'authenticated', roles: ['organizer', 'admin'] } },
      preHandler: [requireAuth(), requireRole('organizer', 'admin')],
      schema: {
        tags: ['Admin Mission'],
        summary: 'Transition mission state (draft->scheduled->live<->paused->ended->frozen)',
        params: missionIdParamsSchema,
        body: transitionMissionBodySchema,
        response: {
          200: adminMissionResponseSchema,
          404: errorResponseSchema,
          409: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const mission = await service.transitionMission({
        missionId: request.params.id,
        to: request.body.to,
        actorId: request.auth!.userId,
        actorRole: request.auth!.role,
        ip: request.ip,
      });
      return reply.status(200).send({ mission });
    },
  );

  typedApp.post(
    '/admin/mission/lockdown',
    {
      config: { authPolicy: { auth: 'authenticated', roles: ['organizer', 'admin'] } },
      preHandler: [requireAuth(), requireRole('organizer', 'admin')],
      schema: {
        tags: ['Admin Mission'],
        summary: 'Toggle emergency lockdown (423 on participant writes)',
        body: lockdownBodySchema,
        response: { 200: adminMissionResponseSchema, 404: errorResponseSchema },
      },
    },
    async (request, reply) => {
      const mission = await service.setLockdown(request.body.lockdown);
      return reply.status(200).send({ mission });
    },
  );

  typedApp.post(
    '/admin/missions/:id/teams/:teamId/start',
    {
      config: { allowEmptyBody: true, authPolicy: { auth: 'authenticated', roles: ['organizer', 'admin'] } },
      preHandler: [requireAuth(), requireRole('organizer', 'admin')],
      schema: {
        tags: ['Admin Mission'],
        summary: 'Manually start a team during a live mission',
        params: missionTeamParamsSchema,
        response: { 200: okResponseSchema, 404: errorResponseSchema, 409: errorResponseSchema },
      },
    },
    async (request, reply) => {
      await service.startSingleTeam(request.params.id, request.params.teamId);
      return reply.status(200).send({ ok: true });
    },
  );

  typedApp.post(
    '/admin/missions/:id/clone',
    {
      config: { allowEmptyBody: true, authPolicy: { auth: 'authenticated', roles: ['organizer', 'admin'] } },
      preHandler: [requireAuth(), requireRole('organizer', 'admin')],
      schema: {
        tags: ['Admin Mission'],
        summary: 'Clone a mission and its content for rehearsal',
        params: missionIdParamsSchema,
        response: { 201: adminMissionResponseSchema, 404: errorResponseSchema },
      },
    },
    async (request, reply) => {
      const mission = await service.cloneMission(request.params.id);
      return reply.status(201).send({ mission });
    },
  );

  typedApp.post(
    '/admin/missions/:id/reset-rehearsal',
    {
      config: { authPolicy: { auth: 'authenticated', roles: ['organizer', 'admin'] } },
      preHandler: [requireAuth(), requireRole('organizer', 'admin')],
      schema: {
        tags: ['Admin Mission'],
        summary: 'Reset team/stage state for a rehearsal mission',
        params: missionIdParamsSchema,
        body: resetRehearsalBodySchema,
        response: { 200: okResponseSchema, 403: errorResponseSchema, 404: errorResponseSchema },
      },
    },
    async (request, reply) => {
      await service.resetRehearsal({
        missionId: request.params.id,
        confirm: request.body.confirm,
        actorRole: request.auth!.role,
      });
      return reply.status(200).send({ ok: true });
    },
  );

  typedApp.post(
    '/stages/:position/submit',
    {
      config: {
        authPolicy: { auth: 'authenticated', roles: ['participant'] },
        rateLimit: { max: 500, timeWindow: '1 minute' },
      },
      preHandler: [requireAuth(), requireRole('participant'), requireTeamMember()],
      schema: {
        tags: ['Mission'],
        summary: 'Submit answers for a stage with idempotency and atomic scoring',
        params: stagePositionParamsSchema,
        body: submitStageBodySchema,
        response: {
          200: submitStageResponseSchema,
          403: errorResponseSchema,
          404: errorResponseSchema,
          409: errorResponseSchema,
          423: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const idempHeader = request.headers['idempotency-key'];
      const idempotencyKey =
        request.body.idempotencyKey ??
        (typeof idempHeader === 'string' && idempHeader.length >= 8
          ? idempHeader
          : `auto-${request.auth!.userId}-${Date.now()}`);
      const res = await service.submitStage({
        teamId: request.team!.teamId,
        userId: request.auth!.userId,
        position: request.params.position,
        answers: request.body.answers,
        idempotencyKey,
        pepper: app.env.ANSWER_HMAC_PEPPER,
        db: app.db,
      });
      return reply.status(200).send(res);
    },
  );

  typedApp.post(
    '/stages/:position/hints/:level',
    {
      config: {
        allowEmptyBody: true,
        authPolicy: { auth: 'authenticated', roles: ['participant'] },
        rateLimit: { max: 500, timeWindow: '1 minute' },
      },
      preHandler: [requireAuth(), requireRole('participant'), requireTeamMember()],
      schema: {
        tags: ['Mission'],
        summary: 'Purchase a stage hint (idempotent per team/stage/level)',
        params: hintParamsSchema,
        response: {
          200: purchaseHintResponseSchema,
          403: errorResponseSchema,
          404: errorResponseSchema,
          409: errorResponseSchema,
          423: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const res = await service.purchaseHint({
        teamId: request.team!.teamId,
        position: request.params.position,
        level: request.params.level,
        db: app.db,
      });
      return reply.status(200).send(res);
    },
  );

  typedApp.post(
    '/mission/exit-code',
    {
      config: {
        authPolicy: { auth: 'authenticated', roles: ['participant'] },
        rateLimit: { max: 500, timeWindow: '1 minute' },
      },
      preHandler: [requireAuth(), requireRole('participant'), requireTeamMember()],
      schema: {
        tags: ['Mission'],
        summary: 'Submit the final exit code to complete the mission',
        body: submitExitCodeBodySchema,
        response: {
          200: submitExitCodeResponseSchema,
          404: errorResponseSchema,
          409: errorResponseSchema,
          423: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const res = await service.submitExitCode({
        teamId: request.team!.teamId,
        code: request.body.code,
        pepper: app.env.ANSWER_HMAC_PEPPER,
        db: app.db,
      });
      return reply.status(200).send(res);
    },
  );
}
