import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { AiClient } from '@/lib/ai.js';
import { errorResponseSchema } from '@/lib/errors.js';
import { requireAuth, requireRole, requireTeamMember } from '@/plugins/auth.js';
import { AiRepo } from './repo.js';
import {
  aiAnomaliesResponseSchema,
  aiCoachBodySchema,
  aiCoachResponseSchema,
  aiDebriefResponseSchema,
  teamIdParamsSchema,
} from './schema.js';
import { AiService } from './service.js';

export async function aiRoutes(
  app: FastifyInstance,
  opts?: { aiClient?: AiClient },
): Promise<void> {
  const typedApp = app.withTypeProvider<ZodTypeProvider>();
  const aiClient = opts?.aiClient ?? new AiClient(app.env, app.redis);
  const service = new AiService(new AiRepo(app.db), aiClient, app.redis, app.env);

  typedApp.post(
    '/ai/coach',
    {
      config: { authPolicy: { auth: 'authenticated', roles: ['participant'] } },
      preHandler: [requireAuth(), requireRole('participant'), requireTeamMember()],
      schema: {
        tags: ['AI'],
        summary: 'Socratic AI hint coach (strictly leak-filtered)',
        body: aiCoachBodySchema,
        response: {
          200: aiCoachResponseSchema,
          403: errorResponseSchema,
          429: errorResponseSchema,
          503: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const res = await service.coach({
        teamId: request.team!.teamId,
        stage: request.body.stage,
        question: request.body.question,
      });
      return reply.status(200).send(res);
    },
  );

  typedApp.post(
    '/admin/ai/debrief/:teamId',
    {
      config: { allowEmptyBody: true, authPolicy: { auth: 'authenticated', roles: ['organizer', 'admin'] } },
      preHandler: [requireAuth(), requireRole('organizer', 'admin')],
      schema: {
        tags: ['AI'],
        summary: 'Generate cached post-mission AI debrief for a team',
        params: teamIdParamsSchema,
        response: {
          200: aiDebriefResponseSchema,
          404: errorResponseSchema,
          503: errorResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const res = await service.debriefTeam(request.params.teamId);
      return reply.status(200).send(res);
    },
  );

  typedApp.post(
    '/admin/ai/anomalies',
    {
      config: { allowEmptyBody: true, authPolicy: { auth: 'authenticated', roles: ['organizer', 'admin'] } },
      preHandler: [requireAuth(), requireRole('organizer', 'admin')],
      schema: {
        tags: ['AI'],
        summary: 'Summarize security anomaly flags in plain English',
        response: {
          200: aiAnomaliesResponseSchema,
          503: errorResponseSchema,
        },
      },
    },
    async (_request, reply) => {
      const res = await service.summarizeAnomalies();
      return reply.status(200).send(res);
    },
  );
}
