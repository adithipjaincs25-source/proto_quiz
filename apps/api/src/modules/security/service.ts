import type { DbClient } from '@/db/index.js';
import { appendTamperEvidentAudit, verifyAuditChain } from '@/lib/audit.js';
import { AppError } from '@/lib/errors.js';
import type { RedisLike } from '@/plugins/redis.js';
import { SecurityRepo } from './repo.js';

export class SecurityService {
  constructor(
    private readonly repo: SecurityRepo,
    private readonly db: DbClient,
    private readonly redis: RedisLike,
  ) {}

  async recordFocusTelemetry(input: {
    teamId: string;
    userId: string;
    lostFocus: boolean;
    durationMs: number;
  }) {
    if (!input.lostFocus) return;

    const key = `telemetry:focus:${input.teamId}:${input.userId}`;
    let count = 1;
    try {
      count = await this.redis.incr(key);
      if (count === 1) await this.redis.expire(key, 600);
    } catch {
      // Non-fatal
    }

    if (count >= 3) {
      await this.repo.insertFlag({
        teamId: input.teamId,
        userId: input.userId,
        kind: 'repeated_focus_loss',
        severity: 'low',
        meta: { count, durationMs: input.durationMs },
      });
    }
  }

  async listFlags(filter: Parameters<SecurityRepo['listFlags']>[0]) {
    const res = await this.repo.listFlags(filter);
    return { ...res, page: filter.page, limit: filter.limit };
  }

  async reviewFlag(input: {
    flagId: string;
    reviewerId: string;
    reviewerRole: string;
    ip: string;
    action: 'reviewed' | 'dismissed';
    note?: string | undefined;
  }) {
    const ok = await this.repo.reviewFlag(
      input.flagId,
      input.reviewerId,
      input.action,
      input.note,
    );
    if (!ok) throw new AppError(404, 'FLAG_NOT_FOUND', 'Security flag not found');

    await appendTamperEvidentAudit(this.db, {
      actorId: input.reviewerId,
      actorRole: input.reviewerRole,
      action: `admin.flag.${input.action}`,
      targetType: 'security_flag',
      targetId: input.flagId,
      meta: { note: input.note ?? null },
      ip: input.ip,
    });
  }

  async verifyAudit() {
    return verifyAuditChain(this.db);
  }
}
