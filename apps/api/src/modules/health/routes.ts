import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { healthzResponseSchema, readyzResponseSchema } from './schema.js';
import { getLivenessStatus, getReadinessStatus } from './service.js';

export async function healthRoutes(app: FastifyInstance): Promise<void> {
  const typedApp = app.withTypeProvider<ZodTypeProvider>();

  typedApp.get(
    '/healthz',
    {
      config: { authPolicy: { auth: 'public' } },
      schema: {
        tags: ['Health'],
        summary: 'Liveness probe',
        description: 'Returns 200 OK when the process is alive. Does not check external dependencies.',
        response: {
          200: healthzResponseSchema,
        },
      },
    },
    async (_request, reply) => {
      return reply.status(200).send(getLivenessStatus());
    },
  );

  typedApp.get(
    '/readyz',
    {
      config: { authPolicy: { auth: 'public' } },
      schema: {
        tags: ['Health'],
        summary: 'Readiness probe',
        description: 'Checks PostgreSQL and Redis connectivity. Returns 503 if either is unavailable.',
        response: {
          200: readyzResponseSchema,
          503: readyzResponseSchema,
        },
      },
    },
    async (_request, reply) => {
      const { isReady, body } = await getReadinessStatus(app.pgPool, app.redis);
      return reply.status(isReady ? 200 : 503).send(body);
    },
  );
}
