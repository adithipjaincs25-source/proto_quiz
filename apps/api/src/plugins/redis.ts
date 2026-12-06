import type { FastifyInstance } from 'fastify';
import { Redis } from 'ioredis';

export interface RedisLike {
  ping(): Promise<string>;
  quit(): Promise<'OK'>;
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ...args: Array<string | number>): Promise<'OK' | null>;
  del(...keys: string[]): Promise<number>;
  incr(key: string): Promise<number>;
  expire(key: string, seconds: number): Promise<number>;
  ttl(key: string): Promise<number>;
  publish(channel: string, message: string): Promise<number>;
  rpush(key: string, ...values: string[]): Promise<number>;
  ltrim(key: string, start: number, stop: number): Promise<'OK'>;
  lrange(key: string, start: number, stop: number): Promise<string[]>;
  zadd(key: string, score: number, member: string): Promise<number>;
  zrevrange(key: string, start: number, stop: number, withScores?: 'WITHSCORES'): Promise<string[]>;
  zrevrank(key: string, member: string): Promise<number | null>;
  zrem(key: string, ...members: string[]): Promise<number>;
  zcard(key: string): Promise<number>;
  duplicate?(): RedisSubscriberLike;
}

export interface RedisSubscriberLike {
  subscribe(...channels: string[]): Promise<unknown>;
  on(event: 'message', listener: (channel: string, message: string) => void): unknown;
  quit(): Promise<'OK'>;
}

declare module 'fastify' {
  interface FastifyInstance {
    redis: RedisLike;
  }
}

export interface RedisPluginOptions {
  redisUrl: string;
  redis?: RedisLike;
}

export async function checkRedisHealth(redis: RedisLike, timeoutMs = 2_000): Promise<boolean> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const pong = await Promise.race([
      redis.ping(),
      new Promise<never>((_, reject) => {
        controller.signal.addEventListener('abort', () =>
          reject(new Error('Redis health check timeout')),
        );
      }),
    ]);
    return pong === 'PONG';
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

export async function registerRedisPlugin(
  app: FastifyInstance,
  options: RedisPluginOptions,
): Promise<void> {
  const ownClient = !options.redis;
  const client: RedisLike =
    options.redis ??
    (new Redis(options.redisUrl, {
      maxRetriesPerRequest: 2,
      enableReadyCheck: true,
      lazyConnect: true,
      retryStrategy(times) {
        return Math.min(times * 200, 2000);
      },
    }) as unknown as RedisLike);

  app.decorate('redis', client);

  if (ownClient) {
    app.addHook('onClose', async () => {
      try {
        await client.quit();
      } catch {
        // Ignore quit errors if Redis was never connected
      }
    });
  }
}
