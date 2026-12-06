import { and, count, desc, eq, isNull } from 'drizzle-orm';
import type { DbClient } from '@/db/index.js';
import { securityFlags } from '@/db/schema/index.js';

export class SecurityRepo {
  constructor(private readonly db: DbClient) {}

  async insertFlag(input: {
    teamId?: string | null;
    userId?: string | null;
    kind: string;
    severity: 'low' | 'medium' | 'high' | 'critical';
    meta: Record<string, unknown>;
  }) {
    await this.db.insert(securityFlags).values({
      teamId: input.teamId ?? null,
      userId: input.userId ?? null,
      kind: input.kind,
      severity: input.severity,
      meta: input.meta,
    });
  }

  async listFlags(filter: {
    severity?: 'low' | 'medium' | 'high' | 'critical' | undefined;
    unreviewedOnly?: boolean | undefined;
    page: number;
    limit: number;
  }) {
    const conditions = [];
    if (filter.severity) conditions.push(eq(securityFlags.severity, filter.severity));
    if (filter.unreviewedOnly) conditions.push(isNull(securityFlags.reviewedBy));
    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
    const offset = (filter.page - 1) * filter.limit;

    const [rows, totalRows] = await Promise.all([
      this.db
        .select()
        .from(securityFlags)
        .where(whereClause)
        .orderBy(desc(securityFlags.createdAt))
        .limit(filter.limit)
        .offset(offset),
      this.db.select({ value: count() }).from(securityFlags).where(whereClause),
    ]);

    return {
      flags: rows.map((r) => ({
        id: r.id,
        teamId: r.teamId,
        userId: r.userId,
        kind: r.kind,
        severity: r.severity,
        meta: r.meta,
        createdAt: r.createdAt.toISOString(),
        reviewedBy: r.reviewedBy,
        reviewedAt: r.reviewedAt?.toISOString() ?? null,
      })),
      total: Number(totalRows[0]?.value ?? 0),
    };
  }

  async reviewFlag(flagId: string, reviewerId: string, action: string, note?: string) {
    const [existing] = await this.db
      .select()
      .from(securityFlags)
      .where(eq(securityFlags.id, flagId))
      .limit(1);
    if (!existing) return false;

    const meta = {
      ...(existing.meta as Record<string, unknown>),
      reviewAction: action,
      ...(note ? { reviewNote: note } : {}),
    };

    await this.db
      .update(securityFlags)
      .set({
        reviewedBy: reviewerId,
        reviewedAt: new Date(),
        meta,
      })
      .where(eq(securityFlags.id, flagId));
    return true;
  }
}
