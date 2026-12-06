import { randomUUID } from 'node:crypto';
import type { FastifyInstance, FastifyRequest } from 'fastify';

export function generateRequestId(req: { headers: Record<string, string | string[] | undefined> }): string {
  const incoming = req.headers['x-request-id'];
  if (typeof incoming === 'string' && /^[a-zA-Z0-9_-]{8,64}$/.test(incoming)) {
    return incoming;
  }
  return randomUUID();
}

export async function registerRequestIdPlugin(app: FastifyInstance): Promise<void> {
  app.addHook('onSend', async (request: FastifyRequest, reply) => {
    void reply.header('x-request-id', request.id);
    void reply.header('x-server-time', String(Date.now()));
  });
}
