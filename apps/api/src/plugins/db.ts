import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { createDbConnection, type DbClient } from '@/db/index.js';

declare module 'fastify' {
  interface FastifyInstance {
    db: DbClient;
    pgPool: Pool;
  }
}

export interface DbPluginOptions {
  databaseUrl: string;
  db?: DbClient;
  pgPool?: Pool;
}

export async function registerDbPlugin(
  app: FastifyInstance,
  options: DbPluginOptions,
): Promise<void> {
  const ownConnection = !options.db || !options.pgPool;
  const conn = ownConnection
    ? createDbConnection(options.databaseUrl)
    : { db: options.db!, pool: options.pgPool! };

  app.decorate('db', conn.db);
  app.decorate('pgPool', conn.pool);

  if (ownConnection) {
    app.addHook('onClose', async () => {
      await conn.pool.end();
    });
  }
}
