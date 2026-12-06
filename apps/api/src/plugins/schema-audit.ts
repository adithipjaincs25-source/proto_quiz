import type { FastifyInstance } from 'fastify';
import { AppError } from '@/lib/errors.js';

const MAX_JSON_DEPTH = 10;

function checkJsonDepth(val: unknown, depth = 0): void {
  if (depth > MAX_JSON_DEPTH) {
    throw new AppError(400, 'JSON_DEPTH_EXCEEDED', `JSON nesting exceeds maximum depth of ${MAX_JSON_DEPTH}`);
  }
  if (Array.isArray(val)) {
    for (const item of val) {
      checkJsonDepth(item, depth + 1);
    }
  } else if (val !== null && typeof val === 'object') {
    for (const v of Object.values(val)) {
      checkJsonDepth(v, depth + 1);
    }
  }
}

declare module 'fastify' {
  interface FastifyContextConfig {
    allowEmptyBody?: boolean;
    rawStream?: boolean;
  }
}

export function registerSchemaAndDepthAudit(app: FastifyInstance): void {
  const missingSchemas: string[] = [];

  app.addHook('preValidation', async (request) => {
    if (request.body && typeof request.body === 'object') {
      checkJsonDepth(request.body);
    }
  });

  app.addHook('onRoute', (routeOptions) => {
    const url = routeOptions.url;
    if (url.startsWith('/docs-api')) {
      return;
    }

    const schema = routeOptions.schema as Record<string, unknown> | undefined;
    const label = `${String(routeOptions.method)} ${url}`;

    if (url.includes('/:') && !schema?.params) {
      missingSchemas.push(`${label} (missing schema.params)`);
    }
    if (!routeOptions.config?.rawStream && !schema?.response) {
      missingSchemas.push(`${label} (missing schema.response)`);
    }
  });

  app.addHook('onReady', async () => {
    if (missingSchemas.length > 0) {
      throw new Error(
        `Route schema audit failed: ${missingSchemas.join(', ')}`,
      );
    }
  });
}
