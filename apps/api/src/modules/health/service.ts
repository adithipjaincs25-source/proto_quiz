import type { Pool } from 'pg';
import { checkDbHealth } from '@/db/index.js';
import { checkRedisHealth, type RedisLike } from '@/plugins/redis.js';
import type { HealthzResponse, ReadyzResponse } from './schema.js';

export function getLivenessStatus(): HealthzResponse {
  return {
    status: 'ok',
    uptimeSeconds: Math.floor(process.uptime()),
    timestamp: new Date().toISOString(),
  };
}

export async function getReadinessStatus(
  pgPool: Pool,
  redis: RedisLike,
): Promise<{ isReady: boolean; body: ReadyzResponse }> {
  const [pgOk, redisOk] = await Promise.all([
    checkDbHealth(pgPool),
    checkRedisHealth(redis),
  ]);

  const isReady = pgOk && redisOk;
  return {
    isReady,
    body: {
      status: isReady ? 'ready' : 'not_ready',
      checks: {
        postgres: pgOk ? 'ok' : 'down',
        redis: redisOk ? 'ok' : 'down',
      },
      timestamp: new Date().toISOString(),
    },
  };
}
