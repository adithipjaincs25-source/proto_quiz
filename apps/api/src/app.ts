import Fastify, { type FastifyInstance, type RouteOptions } from 'fastify';
import fastifyCompress from '@fastify/compress';
import fastifyCookie from '@fastify/cookie';
import fastifyCors from '@fastify/cors';
import fastifyHelmet from '@fastify/helmet';
import fastifyRateLimit from '@fastify/rate-limit';
import fastifySwagger from '@fastify/swagger';
import fastifySwaggerUi from '@fastify/swagger-ui';
import {
  jsonSchemaTransform,
  serializerCompiler,
  validatorCompiler,
} from 'fastify-type-provider-zod';
import type { Pool } from 'pg';
import { loadEnv, type Env } from '@/config/env.js';
import type { DbClient } from '@/db/index.js';
import { timingSafeEqualString } from '@/lib/crypto.js';
import { AppError, registerErrorHandlers } from '@/lib/errors.js';
import { buildLoggerOptions } from '@/lib/logger.js';
import { MetricsRegistry } from '@/lib/metrics.js';
import { adminRoutes } from '@/modules/admin/routes.js';
import { aiRoutes } from '@/modules/ai/routes.js';
import { analyticsRoutes } from '@/modules/analytics/routes.js';
import { authRoutes } from '@/modules/auth/routes.js';
import { collabRoutes } from '@/modules/collab/routes.js';
import { evidenceRoutes } from '@/modules/evidence/routes.js';
import { healthRoutes } from '@/modules/health/routes.js';
import { missionRoutes } from '@/modules/mission/routes.js';
import { securityRoutes } from '@/modules/security/routes.js';
import { teamsRoutes } from '@/modules/teams/routes.js';
import { registerAuthPolicyEnforcement } from '@/plugins/auth.js';
import { registerConfigPlugin } from '@/plugins/config.js';
import { registerCsrfProtection } from '@/plugins/csrf.js';
import { registerDbPlugin } from '@/plugins/db.js';
import { registerRedisPlugin, type RedisLike } from '@/plugins/redis.js';
import { generateRequestId, registerRequestIdPlugin } from '@/plugins/request-id.js';
import { registerSchemaAndDepthAudit } from '@/plugins/schema-audit.js';

export interface BuildAppOptions {
  env?: Env;
  db?: DbClient;
  pgPool?: Pool;
  redis?: RedisLike;
  disableLogger?: boolean;
  onRouteAudit?: (route: RouteOptions) => void;
}

export async function buildApp(options: BuildAppOptions = {}): Promise<FastifyInstance> {
  const env = options.env ?? loadEnv();

  const app = Fastify({
    logger: options.disableLogger ? false : buildLoggerOptions(env),
    genReqId: generateRequestId,
    requestIdHeader: 'x-request-id',
    trustProxy: true,
    bodyLimit: 1_048_576, // 1 MiB
    keepAliveTimeout: 65_000,
    connectionTimeout: 10_000,
  });

  if (options.onRouteAudit) {
    app.addHook('onRoute', options.onRouteAudit);
  }

  const metrics = new MetricsRegistry();
  app.addHook('onResponse', async (request, reply) => {
    metrics.recordRequest(reply.elapsedTime, reply.statusCode);
  });

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  await registerConfigPlugin(app, env);
  await registerRequestIdPlugin(app);
  await registerDbPlugin(app, {
    databaseUrl: env.DATABASE_URL,
    ...(options.db ? { db: options.db } : {}),
    ...(options.pgPool ? { pgPool: options.pgPool } : {}),
  });
  await registerRedisPlugin(app, {
    redisUrl: env.REDIS_URL,
    ...(options.redis ? { redis: options.redis } : {}),
  });

  await app.register(fastifyHelmet, {
    contentSecurityPolicy:
      env.NODE_ENV === 'production'
        ? {
            directives: {
              defaultSrc: ["'none'"],
              frameAncestors: ["'none'"],
              baseUri: ["'none'"],
              formAction: ["'none'"],
            },
          }
        : false,
    hsts: { maxAge: 31536000, includeSubDomains: true, preload: true },
    referrerPolicy: { policy: 'no-referrer' },
    crossOriginOpenerPolicy: { policy: 'same-origin' },
    crossOriginResourcePolicy: { policy: 'same-origin' },
  });

  app.addHook('onSend', async (_request, reply) => {
    void reply.header('Permissions-Policy', 'geolocation=(), microphone=(), camera=()');
  });

  await app.register(fastifyCors, {
    origin: env.CORS_ORIGINS,
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  });

  await app.register(fastifyCookie, {
    secret: env.COOKIE_SECRET,
  });

  await app.register(fastifyCompress, { global: true, threshold: 1024 });

  await app.register(fastifyRateLimit, {
    global: true,
    max: 600,
    timeWindow: '1 minute',
    keyGenerator: (request) => request.team?.teamId ?? request.auth?.userId ?? request.ip,
    addHeadersOnExceeding: { 'x-ratelimit-limit': true, 'x-ratelimit-remaining': true },
    addHeaders: { 'retry-after': true },
  });

  await registerCsrfProtection(app, env.CORS_ORIGINS);

  await app.register(fastifySwagger, {
    openapi: {
      openapi: '3.1.0',
      info: {
        title: 'NexaCorp Round 2 Co-op Mission API',
        description: 'Backend API for the 45-minute 2-player cyber-investigation game.',
        version: '0.1.0',
      },
      components: {
        securitySchemes: {
          bearerAuth: {
            type: 'http',
            scheme: 'bearer',
            bearerFormat: 'JWT',
          },
        },
      },
    },
    transform: jsonSchemaTransform,
  });

  if (env.NODE_ENV !== 'production') {
    await app.register(fastifySwaggerUi, {
      routePrefix: '/docs-api',
    });
  }

  registerErrorHandlers(app);
  registerAuthPolicyEnforcement(app);
  registerSchemaAndDepthAudit(app);

  await app.register(healthRoutes);
  await app.register(authRoutes);
  await app.register(teamsRoutes);
  await app.register(adminRoutes);
  await app.register(missionRoutes);
  await app.register(evidenceRoutes);
  await app.register(collabRoutes);
  await app.register(analyticsRoutes);
  await app.register(aiRoutes);
  await app.register(securityRoutes);

  app.get(
    '/metrics',
    {
      config: { authPolicy: { auth: 'public' }, rawStream: true },
    },
    async (request, reply) => {
      const token = request.headers['x-metrics-token'];
      if (typeof token !== 'string' || !timingSafeEqualString(token, env.ASSET_SIGNING_SECRET)) {
        throw new AppError(401, 'UNAUTHORIZED', 'Invalid metrics token');
      }
      return reply
        .status(200)
        .header('Content-Type', 'text/plain; version=0.0.4; charset=utf-8')
        .send(metrics.renderPrometheus({ pgPool: app.pgPool }));
    },
  );

  return app;
}
