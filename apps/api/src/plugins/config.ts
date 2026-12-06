import type { FastifyInstance } from 'fastify';
import type { Env } from '@/config/env.js';

declare module 'fastify' {
  interface FastifyInstance {
    env: Env;
  }
}

export async function registerConfigPlugin(app: FastifyInstance, env: Env): Promise<void> {
  app.decorate('env', env);
}
