import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { AppError, errorResponseSchema } from '@/lib/errors.js';
import type { AssetStorage } from '@/lib/storage.js';
import { requireAuth, requireRole, requireTeamMember } from '@/plugins/auth.js';
import { EvidenceRepo } from './repo.js';
import {
  addVariantsBodySchema,
  adminEvidenceResponseSchema,
  createEvidenceBodySchema,
  evidenceIdParamsSchema,
  fileParamsSchema,
  fileQuerySchema,
  missionStageParamsSchema,
  okResponseSchema,
  publishContentBodySchema,
  publishResponseSchema,
  reorderEvidenceBodySchema,
  rollbackParamsSchema,
  setExitCodeBodySchema,
  stageEvidenceResponseSchema,
  stageIdParamsSchema,
  stagePositionParamsSchema,
  updateEvidenceBodySchema,
  upsertAnswerFieldsBodySchema,
  upsertAnswerFieldsResponseSchema,
  upsertHintsBodySchema,
} from './schema.js';
import { EvidenceService } from './service.js';

export async function evidenceRoutes(
  app: FastifyInstance,
  opts?: { storage?: AssetStorage },
): Promise<void> {
  const typedApp = app.withTypeProvider<ZodTypeProvider>();
  const service = new EvidenceService(
    new EvidenceRepo(app.db),
    app.redis,
    app.env,
    opts?.storage,
  );

  typedApp.get(
    '/stages/:position/evidence',
    {
      config: { authPolicy: { auth: 'authenticated', roles: ['participant'] } },
      preHandler: [requireAuth(), requireRole('participant'), requireTeamMember()],
      schema: {
        tags: ['Evidence'],
        summary: 'Fetch role-filtered published evidence for an unlocked stage',
        params: stagePositionParamsSchema,
        response: {
          200: stageEvidenceResponseSchema,
          304: z.undefined(),
          403: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const { etag, payload } = await service.getParticipantStageEvidence({
        teamId: request.team!.teamId,
        agentRole: request.team!.agentRole,
        position: request.params.position,
      });

      if (request.headers['if-none-match'] === etag) {
        return reply
          .status(304)
          .header('ETag', etag)
          .header('Cache-Control', 'private, max-age=30')
          .send(undefined);
      }

      return reply
        .status(200)
        .header('ETag', etag)
        .header('Cache-Control', 'private, max-age=30')
        .send(payload);
    },
  );

  typedApp.get(
    '/evidence/files/:id',
    {
      config: { authPolicy: { auth: 'authenticated', roles: ['participant'] }, rawStream: true },
      preHandler: [requireAuth(), requireRole('participant'), requireTeamMember()],
      schema: {
        tags: ['Evidence'],
        summary: 'Download a signed evidence file bound to the caller team',
        params: fileParamsSchema,
        querystring: fileQuerySchema,
      },
    },
    async (request, reply) => {
      const asset = await service.getSignedAsset({
        fileId: request.params.id,
        teamId: request.team!.teamId,
        expMs: request.query.exp,
        sig: request.query.sig,
      });

      return reply
        .status(200)
        .header('Content-Type', asset.contentType)
        .header('Cache-Control', 'private, max-age=300')
        .send(asset.data);
    },
  );

  typedApp.post(
    '/admin/missions/:missionId/stages/:stageId/evidence',
    {
      config: { authPolicy: { auth: 'authenticated', roles: ['organizer', 'admin'] } },
      preHandler: [requireAuth(), requireRole('organizer', 'admin')],
      schema: {
        tags: ['Admin Content'],
        summary: 'Create a draft or published evidence item',
        params: missionStageParamsSchema,
        body: createEvidenceBodySchema,
        response: { 201: adminEvidenceResponseSchema },
      },
    },
    async (request, reply) => {
      const item = await service.createEvidence({
        actorId: request.auth!.userId,
        actorRole: request.auth!.role,
        ip: request.ip,
        stageId: request.params.stageId,
        data: {
          stageId: request.params.stageId,
          ...request.body,
        },
      });
      return reply.status(201).send({ item });
    },
  );

  typedApp.patch(
    '/admin/evidence/:id',
    {
      config: { authPolicy: { auth: 'authenticated', roles: ['organizer', 'admin'] } },
      preHandler: [requireAuth(), requireRole('organizer', 'admin')],
      schema: {
        tags: ['Admin Content'],
        summary: 'Update an evidence item with optimistic concurrency (If-Match)',
        params: evidenceIdParamsSchema,
        body: updateEvidenceBodySchema,
        response: {
          200: adminEvidenceResponseSchema,
          400: errorResponseSchema,
          404: errorResponseSchema,
          409: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const ifMatch = request.headers['if-match'];
      const expectedVersion =
        typeof ifMatch === 'string' ? Number.parseInt(ifMatch.replace(/"/g, ''), 10) : NaN;
      if (!Number.isInteger(expectedVersion) || expectedVersion < 1) {
        throw new AppError(
          400,
          'IF_MATCH_REQUIRED',
          'If-Match header with integer version is required',
        );
      }

      const patch: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(request.body)) {
        if (v !== undefined) patch[k] = v;
      }

      const item = await service.updateEvidence({
        actorId: request.auth!.userId,
        actorRole: request.auth!.role,
        ip: request.ip,
        id: request.params.id,
        expectedVersion,
        patch,
      });
      return reply.status(200).send({ item });
    },
  );

  typedApp.delete(
    '/admin/evidence/:id',
    {
      config: { authPolicy: { auth: 'authenticated', roles: ['organizer', 'admin'] } },
      preHandler: [requireAuth(), requireRole('organizer', 'admin')],
      schema: {
        tags: ['Admin Content'],
        summary: 'Delete an evidence item',
        params: evidenceIdParamsSchema,
        response: { 200: okResponseSchema, 404: errorResponseSchema },
      },
    },
    async (request, reply) => {
      await service.deleteEvidence({
        actorId: request.auth!.userId,
        actorRole: request.auth!.role,
        ip: request.ip,
        id: request.params.id,
      });
      return reply.status(200).send({ ok: true });
    },
  );

  typedApp.post(
    '/admin/missions/:missionId/stages/:stageId/evidence/reorder',
    {
      config: { authPolicy: { auth: 'authenticated', roles: ['organizer', 'admin'] } },
      preHandler: [requireAuth(), requireRole('organizer', 'admin')],
      schema: {
        tags: ['Admin Content'],
        summary: 'Reorder evidence items within a stage',
        params: missionStageParamsSchema,
        body: reorderEvidenceBodySchema,
        response: { 200: okResponseSchema },
      },
    },
    async (request, reply) => {
      await service.reorderEvidence({
        actorId: request.auth!.userId,
        actorRole: request.auth!.role,
        ip: request.ip,
        stageId: request.params.stageId,
        orderedIds: request.body.orderedIds,
      });
      return reply.status(200).send({ ok: true });
    },
  );

  typedApp.put(
    '/admin/stages/:stageId/answer-fields',
    {
      config: { authPolicy: { auth: 'authenticated', roles: ['organizer', 'admin'] } },
      preHandler: [requireAuth(), requireRole('organizer', 'admin')],
      schema: {
        tags: ['Admin Content'],
        summary: 'Upsert answer fields (hashed immediately with ANSWER_HMAC_PEPPER)',
        params: stageIdParamsSchema,
        body: upsertAnswerFieldsBodySchema,
        response: { 200: upsertAnswerFieldsResponseSchema },
      },
    },
    async (request, reply) => {
      const fields = await service.upsertAnswerFields({
        actorId: request.auth!.userId,
        actorRole: request.auth!.role,
        ip: request.ip,
        stageId: request.params.stageId,
        fields: request.body.fields,
      });
      return reply.status(200).send({ fields });
    },
  );

  typedApp.post(
    '/admin/answer-fields/:id/variants',
    {
      config: { authPolicy: { auth: 'authenticated', roles: ['organizer', 'admin'] } },
      preHandler: [requireAuth(), requireRole('organizer', 'admin')],
      schema: {
        tags: ['Admin Content'],
        summary: 'Add accepted answer variants (hashed immediately)',
        params: evidenceIdParamsSchema,
        body: addVariantsBodySchema,
        response: { 200: okResponseSchema, 404: errorResponseSchema },
      },
    },
    async (request, reply) => {
      await service.addAnswerVariants({
        actorId: request.auth!.userId,
        actorRole: request.auth!.role,
        ip: request.ip,
        fieldId: request.params.id,
        variants: request.body.variants,
      });
      return reply.status(200).send({ ok: true });
    },
  );

  typedApp.put(
    '/admin/stages/:stageId/hints',
    {
      config: { authPolicy: { auth: 'authenticated', roles: ['organizer', 'admin'] } },
      preHandler: [requireAuth(), requireRole('organizer', 'admin')],
      schema: {
        tags: ['Admin Content'],
        summary: 'Upsert 3-level hints for a stage',
        params: stageIdParamsSchema,
        body: upsertHintsBodySchema,
        response: { 200: okResponseSchema },
      },
    },
    async (request, reply) => {
      await service.upsertHints({
        actorId: request.auth!.userId,
        actorRole: request.auth!.role,
        ip: request.ip,
        stageId: request.params.stageId,
        hints: request.body.hints,
      });
      return reply.status(200).send({ ok: true });
    },
  );

  typedApp.put(
    '/admin/missions/:id/exit-code',
    {
      config: { authPolicy: { auth: 'authenticated', roles: ['organizer', 'admin'] } },
      preHandler: [requireAuth(), requireRole('organizer', 'admin')],
      schema: {
        tags: ['Admin Content'],
        summary: 'Set final exit code (stored as HMAC only)',
        params: evidenceIdParamsSchema,
        body: setExitCodeBodySchema,
        response: { 200: okResponseSchema, 404: errorResponseSchema },
      },
    },
    async (request, reply) => {
      await service.setExitCode({
        actorId: request.auth!.userId,
        actorRole: request.auth!.role,
        ip: request.ip,
        missionId: request.params.id,
        exitCode: request.body.exitCode,
      });
      return reply.status(200).send({ ok: true });
    },
  );

  typedApp.post(
    '/admin/content/publish',
    {
      config: { authPolicy: { auth: 'authenticated', roles: ['organizer', 'admin'] } },
      preHandler: [requireAuth(), requireRole('organizer', 'admin')],
      schema: {
        tags: ['Admin Content'],
        summary: 'Publish draft evidence and create a versioned snapshot',
        body: publishContentBodySchema,
        response: { 200: publishResponseSchema, 404: errorResponseSchema },
      },
    },
    async (request, reply) => {
      const res = await service.publishContent({
        actorId: request.auth!.userId,
        actorRole: request.auth!.role,
        ip: request.ip,
        missionId: request.body.missionId,
      });
      return reply.status(200).send(res);
    },
  );

  typedApp.post(
    '/admin/content/rollback/:version',
    {
      config: { authPolicy: { auth: 'authenticated', roles: ['organizer', 'admin'] } },
      preHandler: [requireAuth(), requireRole('organizer', 'admin')],
      schema: {
        tags: ['Admin Content'],
        summary: 'Rollback published evidence to a prior snapshot version',
        params: rollbackParamsSchema,
        body: publishContentBodySchema,
        response: { 200: publishResponseSchema, 404: errorResponseSchema },
      },
    },
    async (request, reply) => {
      const res = await service.rollbackContent({
        actorId: request.auth!.userId,
        actorRole: request.auth!.role,
        ip: request.ip,
        missionId: request.body.missionId,
        version: request.params.version,
      });
      return reply.status(200).send(res);
    },
  );
}
