import crypto from 'node:crypto';
import { asc, sql } from 'drizzle-orm';
import type { DbClient } from '@/db/index.js';
import { auditLog } from '@/db/schema/index.js';

const AUDIT_ADVISORY_LOCK_ID = 948271002;

function sortKeys(val: unknown): unknown {
  if (Array.isArray(val)) return val.map(sortKeys);
  if (val !== null && typeof val === 'object') {
    const sorted: Record<string, unknown> = {};
    for (const k of Object.keys(val as Record<string, unknown>).sort()) {
      sorted[k] = sortKeys((val as Record<string, unknown>)[k]);
    }
    return sorted;
  }
  return val;
}

function canonicalAuditPayload(entry: {
  actorId: string | null;
  actorRole: string;
  action: string;
  targetType: string;
  targetId: string | null;
  meta: unknown;
  prevHash: string;
}): string {
  return JSON.stringify(
    sortKeys({
      actorId: entry.actorId,
      actorRole: entry.actorRole,
      action: entry.action,
      targetType: entry.targetType,
      targetId: entry.targetId,
      meta: entry.meta ?? {},
      prevHash: entry.prevHash,
    }),
  );
}

export function computeAuditHash(
  prevHash: string,
  entry: {
    actorId: string | null;
    actorRole: string;
    action: string;
    targetType: string;
    targetId: string | null;
    meta: unknown;
  },
): string {
  const canonical = canonicalAuditPayload({ ...entry, prevHash });
  return crypto.createHash('sha256').update(`${prevHash}||${canonical}`, 'utf8').digest('hex');
}

export async function appendTamperEvidentAudit(
  db: DbClient,
  input: {
    actorId: string | null;
    actorRole: string;
    action: string;
    targetType: string;
    targetId: string | null;
    meta: Record<string, unknown>;
    ip: string | null;
  },
): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(${AUDIT_ADVISORY_LOCK_ID})`);

    const [last] = await tx
      .select({ hash: auditLog.hash })
      .from(auditLog)
      .orderBy(sql`${auditLog.id} DESC`)
      .limit(1);

    const prevHash = last?.hash ?? 'GENESIS';
    const hash = computeAuditHash(prevHash, input);

    await tx.insert(auditLog).values({
      actorId: input.actorId,
      actorRole: input.actorRole,
      action: input.action,
      targetType: input.targetType,
      targetId: input.targetId,
      meta: input.meta,
      ip: input.ip,
      prevHash,
      hash,
    });
  });
}

export async function verifyAuditChain(db: DbClient): Promise<{
  valid: boolean;
  checkedCount: number;
  brokenAtId: number | null;
}> {
  const rows = await db.select().from(auditLog).orderBy(asc(auditLog.id));
  let expectedPrev = 'GENESIS';

  for (const row of rows) {
    if (row.prevHash !== expectedPrev) {
      return { valid: false, checkedCount: rows.length, brokenAtId: row.id };
    }
    const recomputed = computeAuditHash(row.prevHash, {
      actorId: row.actorId,
      actorRole: row.actorRole,
      action: row.action,
      targetType: row.targetType,
      targetId: row.targetId,
      meta: row.meta,
    });
    // Support legacy entries created with JSON-only hash before v2 || separator
    const legacyHash = crypto
      .createHash('sha256')
      .update(canonicalAuditPayload({ ...row, prevHash: row.prevHash }), 'utf8')
      .digest('hex');

    if (row.hash !== recomputed && row.hash !== legacyHash) {
      return { valid: false, checkedCount: rows.length, brokenAtId: row.id };
    }
    expectedPrev = row.hash;
  }

  return { valid: true, checkedCount: rows.length, brokenAtId: null };
}
