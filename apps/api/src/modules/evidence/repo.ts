import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import type { DbClient } from '@/db/index.js';
import {
  answerFields,
  auditLog,
  contentSnapshots,
  evidenceItems,
  hints,
  missions,
  stages,
  teamStageState,
} from '@/db/schema/index.js';

export interface EvidenceRecord {
  id: string;
  stageId: string;
  kind: 'table' | 'log' | 'email' | 'chat' | 'file' | 'note' | 'image';
  title: string;
  body: unknown;
  roleVisibility: 'both' | 'agent1' | 'agent2';
  integrity: 'verified' | 'partial' | 'failed' | 'none';
  clockNotice: string | null;
  position: number;
  version: number;
  status: 'draft' | 'published';
  seedVariantKey: string | null;
}

export class EvidenceRepo {
  constructor(private readonly db: DbClient) {}

  async getTeamAccessibleStage(teamId: string, position: number): Promise<{
    missionId: string;
    contentVersion: number;
    variantsEnabled: boolean;
    stageId: string;
  } | null> {
    const [row] = await this.db
      .select({
        missionId: missions.id,
        contentVersion: missions.contentVersion,
        variantsEnabled: missions.variantsEnabled,
        stageId: stages.id,
        stateStatus: teamStageState.status,
      })
      .from(teamStageState)
      .innerJoin(stages, eq(stages.id, teamStageState.stageId))
      .innerJoin(missions, eq(missions.id, stages.missionId))
      .where(
        and(
          eq(teamStageState.teamId, teamId),
          eq(stages.position, position),
          inArray(teamStageState.status, ['open', 'solved']),
        ),
      )
      .orderBy(sql`${missions.createdAt} DESC`)
      .limit(1);

    if (!row) return null;
    return {
      missionId: row.missionId,
      contentVersion: row.contentVersion,
      variantsEnabled: row.variantsEnabled,
      stageId: row.stageId,
    };
  }

  async listPublishedEvidenceForStage(stageId: string): Promise<EvidenceRecord[]> {
    return this.db
      .select()
      .from(evidenceItems)
      .where(and(eq(evidenceItems.stageId, stageId), eq(evidenceItems.status, 'published')))
      .orderBy(asc(evidenceItems.position));
  }

  async createEvidenceItem(input: {
    stageId: string;
    kind: EvidenceRecord['kind'];
    title: string;
    body: Record<string, unknown>;
    roleVisibility: EvidenceRecord['roleVisibility'];
    integrity: EvidenceRecord['integrity'];
    clockNotice?: string | null | undefined;
    position: number;
    status: EvidenceRecord['status'];
    seedVariantKey?: string | null | undefined;
  }): Promise<EvidenceRecord> {
    const [created] = await this.db
      .insert(evidenceItems)
      .values({
        stageId: input.stageId,
        kind: input.kind,
        title: input.title,
        body: input.body,
        roleVisibility: input.roleVisibility,
        integrity: input.integrity,
        clockNotice: input.clockNotice ?? null,
        position: input.position,
        status: input.status,
        seedVariantKey: input.seedVariantKey ?? null,
      })
      .returning();
    return created!;
  }

  async updateEvidenceItemOptimistic(
    id: string,
    expectedVersion: number,
    patch: Partial<{
      kind: EvidenceRecord['kind'];
      title: string;
      body: Record<string, unknown>;
      roleVisibility: EvidenceRecord['roleVisibility'];
      integrity: EvidenceRecord['integrity'];
      clockNotice: string | null;
      position: number;
      status: EvidenceRecord['status'];
      seedVariantKey: string | null;
    }>,
  ): Promise<{ conflict: boolean; item: EvidenceRecord | null }> {
    const [existing] = await this.db
      .select({ id: evidenceItems.id })
      .from(evidenceItems)
      .where(eq(evidenceItems.id, id))
      .limit(1);

    if (!existing) {
      return { conflict: false, item: null };
    }

    const [updated] = await this.db
      .update(evidenceItems)
      .set({
        ...patch,
        version: sql`${evidenceItems.version} + 1`,
      })
      .where(and(eq(evidenceItems.id, id), eq(evidenceItems.version, expectedVersion)))
      .returning();

    if (!updated) {
      return { conflict: true, item: null };
    }
    return { conflict: false, item: updated };
  }

  async deleteEvidenceItem(id: string): Promise<boolean> {
    const deleted = await this.db
      .delete(evidenceItems)
      .where(eq(evidenceItems.id, id))
      .returning({ id: evidenceItems.id });
    return deleted.length > 0;
  }

  async reorderEvidence(stageId: string, orderedIds: string[]): Promise<void> {
    await this.db.transaction(async (tx) => {
      for (let i = 0; i < orderedIds.length; i++) {
        await tx
          .update(evidenceItems)
          .set({ position: i, version: sql`${evidenceItems.version} + 1` })
          .where(and(eq(evidenceItems.id, orderedIds[i]!), eq(evidenceItems.stageId, stageId)));
      }
    });
  }

  async upsertAnswerFields(
    stageId: string,
    fields: Array<{
      key: string;
      label: string;
      points: number;
      matchType: 'exact' | 'set' | 'ordered_set';
      answerHmac: string[];
      position: number;
    }>,
  ) {
    return this.db.transaction(async (tx) => {
      const results = [];
      for (const f of fields) {
        const [upserted] = await tx
          .insert(answerFields)
          .values({
            stageId,
            key: f.key,
            label: f.label,
            points: f.points,
            matchType: f.matchType,
            answerHmac: f.answerHmac,
            position: f.position,
          })
          .onConflictDoUpdate({
            target: [answerFields.stageId, answerFields.key],
            set: {
              label: f.label,
              points: f.points,
              matchType: f.matchType,
              answerHmac: f.answerHmac,
              position: f.position,
            },
          })
          .returning();
        results.push(upserted!);
      }
      return results;
    });
  }

  async appendAnswerVariants(fieldId: string, newHmacs: string[]) {
    const [existing] = await this.db
      .select()
      .from(answerFields)
      .where(eq(answerFields.id, fieldId))
      .limit(1);
    if (!existing) return null;

    const merged = Array.from(new Set([...existing.answerHmac, ...newHmacs]));
    const [updated] = await this.db
      .update(answerFields)
      .set({ answerHmac: merged })
      .where(eq(answerFields.id, fieldId))
      .returning();
    return updated ?? null;
  }

  async upsertHints(
    stageId: string,
    hintList: Array<{
      level: number;
      text: string;
      costPoints: number;
      cooldownSeconds: number;
    }>,
  ): Promise<void> {
    await this.db.transaction(async (tx) => {
      for (const h of hintList) {
        await tx
          .insert(hints)
          .values({ stageId, ...h })
          .onConflictDoUpdate({
            target: [hints.stageId, hints.level],
            set: {
              text: h.text,
              costPoints: h.costPoints,
              cooldownSeconds: h.cooldownSeconds,
            },
          });
      }
    });
  }

  async setMissionExitCodeHmac(missionId: string, exitCodeHmac: string): Promise<boolean> {
    const updated = await this.db
      .update(missions)
      .set({ exitCodeHmac, version: sql`${missions.version} + 1` })
      .where(eq(missions.id, missionId))
      .returning({ id: missions.id });
    return updated.length > 0;
  }

  async publishMissionContent(missionId: string, publishedBy: string): Promise<number> {
    return this.db.transaction(async (tx) => {
      const [mission] = await tx
        .select()
        .from(missions)
        .where(eq(missions.id, missionId))
        .limit(1);
      if (!mission) throw new Error('MISSION_NOT_FOUND');

      const stageRows = await tx
        .select()
        .from(stages)
        .where(eq(stages.missionId, missionId))
        .orderBy(asc(stages.position));
      const stageIds = stageRows.map((s) => s.id);

      if (stageIds.length > 0) {
        await tx
          .update(evidenceItems)
          .set({ status: 'published', version: sql`${evidenceItems.version} + 1` })
          .where(inArray(evidenceItems.stageId, stageIds));
      }

      const items =
        stageIds.length > 0
          ? await tx
              .select()
              .from(evidenceItems)
              .where(inArray(evidenceItems.stageId, stageIds))
          : [];

      const nextVersion = mission.contentVersion + 1;
      await tx
        .update(missions)
        .set({ contentVersion: nextVersion })
        .where(eq(missions.id, missionId));

      await tx.insert(contentSnapshots).values({
        missionId,
        version: nextVersion,
        snapshot: { items },
        publishedBy,
      });

      return nextVersion;
    });
  }

  async rollbackMissionContent(missionId: string, targetVersion: number): Promise<number> {
    return this.db.transaction(async (tx) => {
      const [mission] = await tx
        .select()
        .from(missions)
        .where(eq(missions.id, missionId))
        .limit(1);
      if (!mission) throw new Error('MISSION_NOT_FOUND');

      const [snap] = await tx
        .select()
        .from(contentSnapshots)
        .where(
          and(
            eq(contentSnapshots.missionId, missionId),
            eq(contentSnapshots.version, targetVersion),
          ),
        )
        .limit(1);
      if (!snap) throw new Error('SNAPSHOT_NOT_FOUND');

      const stageRows = await tx
        .select({ id: stages.id })
        .from(stages)
        .where(eq(stages.missionId, missionId));
      const stageIds = stageRows.map((s) => s.id);

      if (stageIds.length > 0) {
        await tx.delete(evidenceItems).where(inArray(evidenceItems.stageId, stageIds));
      }

      const snapshotData = snap.snapshot as { items?: EvidenceRecord[] };
      const items = snapshotData.items ?? [];
      if (items.length > 0) {
        await tx.insert(evidenceItems).values(
          items.map((it) => ({
            id: it.id,
            stageId: it.stageId,
            kind: it.kind,
            title: it.title,
            body: it.body as Record<string, unknown>,
            roleVisibility: it.roleVisibility,
            integrity: it.integrity,
            clockNotice: it.clockNotice,
            position: it.position,
            version: it.version,
            status: it.status,
            seedVariantKey: it.seedVariantKey,
          })),
        );
      }

      const nextVersion = mission.contentVersion + 1;
      await tx
        .update(missions)
        .set({ contentVersion: nextVersion })
        .where(eq(missions.id, missionId));

      return nextVersion;
    });
  }

  async appendAuditLog(input: {
    actorId: string;
    actorRole: string;
    action: string;
    targetType: string;
    targetId: string | null;
    meta: Record<string, unknown>;
    ip: string;
  }): Promise<void> {
    await this.db.transaction(async (tx) => {
      const [last] = await tx
        .select({ hash: auditLog.hash })
        .from(auditLog)
        .orderBy(sql`${auditLog.id} DESC`)
        .limit(1);

      const prevHash = last?.hash ?? 'GENESIS';
      const payload = JSON.stringify({
        actorId: input.actorId,
        actorRole: input.actorRole,
        action: input.action,
        targetType: input.targetType,
        targetId: input.targetId,
        meta: input.meta,
        prevHash,
      });
      const { createHash } = await import('node:crypto');
      const hash = createHash('sha256').update(payload).digest('hex');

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
}
