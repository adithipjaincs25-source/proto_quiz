import crypto from 'node:crypto';
import path from 'node:path';
import type { Env } from '@/config/env.js';
import { computeFieldHmacs, hmacExactAnswer } from '@/lib/answers.js';
import { jitterTtlSeconds, SingleFlightCache } from '@/lib/cache.js';
import { AppError } from '@/lib/errors.js';
import {
  ASSET_URL_TTL_SECONDS,
  LocalDiskAssetStorage,
  signAssetParams,
  verifyAssetSignature,
  type AssetStorage,
} from '@/lib/storage.js';
import { applyVariantTemplates, generateTeamVariants } from '@/lib/variants.js';
import type { AgentRole } from '@/plugins/auth.js';
import type { RedisLike } from '@/plugins/redis.js';
import { EvidenceRepo, type EvidenceRecord } from './repo.js';

const EVIDENCE_CACHE_TTL_SECONDS = 300;

function evidenceCacheKey(missionId: string, contentVersion: number, position: number): string {
  return `evidence:${missionId}:v${contentVersion}:stage:${position}`;
}

export class EvidenceService {
  private readonly storage: AssetStorage;
  private readonly cache = new SingleFlightCache();

  constructor(
    private readonly repo: EvidenceRepo,
    private readonly redis: RedisLike,
    private readonly env: Env,
    storage?: AssetStorage,
  ) {
    this.storage =
      storage ??
      new LocalDiskAssetStorage(path.resolve(process.cwd(), 'storage/evidence'));
  }

  async getParticipantStageEvidence(input: {
    teamId: string;
    agentRole: AgentRole;
    position: number;
  }) {
    const access = await this.repo.getTeamAccessibleStage(input.teamId, input.position);
    if (!access) {
      // Always 403 so locked vs non-existent stage never leaks
      throw new AppError(403, 'STAGE_LOCKED', 'Stage evidence is locked or unavailable');
    }

    const cacheKey = evidenceCacheKey(access.missionId, access.contentVersion, input.position);
    const allPublished = await this.cache.getOrLoad(cacheKey, 15_000, async () => {
      try {
        const cached = await this.redis.get(cacheKey);
        if (cached) {
          return JSON.parse(cached) as EvidenceRecord[];
        }
      } catch {
        // Cache miss / Redis down
      }

      const fresh = await this.repo.listPublishedEvidenceForStage(access.stageId);
      try {
        await this.redis.set(
          cacheKey,
          JSON.stringify(fresh),
          'EX',
          jitterTtlSeconds(EVIDENCE_CACHE_TTL_SECONDS, 30),
        );
      } catch {
        // Non-fatal
      }
      return fresh;
    });

    const visible = allPublished.filter(
      (item) => item.roleVisibility === 'both' || item.roleVisibility === input.agentRole,
    );

    const variants = access.variantsEnabled
      ? generateTeamVariants(input.teamId, access.missionId, this.env.ANSWER_HMAC_PEPPER)
      : null;

    const expMs = Date.now() + ASSET_URL_TTL_SECONDS * 1000;

    const items = visible.map((item) => {
      const body =
        variants && item.seedVariantKey
          ? applyVariantTemplates(item.body, variants)
          : item.body;

      let signedUrl: string | undefined;
      if (
        (item.kind === 'image' || item.kind === 'file') &&
        body !== null &&
        typeof body === 'object' &&
        'fileKey' in body &&
        typeof (body as { fileKey?: unknown }).fileKey === 'string'
      ) {
        const fileKey = (body as { fileKey: string }).fileKey;
        const sig = signAssetParams({
          fileId: fileKey,
          teamId: input.teamId,
          expMs,
          secret: this.env.ASSET_SIGNING_SECRET,
        });
        signedUrl = `/evidence/files/${encodeURIComponent(fileKey)}?exp=${expMs}&sig=${sig}`;
      }

      return {
        id: item.id,
        kind: item.kind,
        title: item.title,
        body,
        roleVisibility: item.roleVisibility,
        integrity: item.integrity,
        clockNotice: item.clockNotice,
        position: item.position,
        ...(signedUrl ? { signedUrl } : {}),
      };
    });

    const etagHash = crypto
      .createHash('sha1')
      .update(`${access.contentVersion}:${input.position}:${input.agentRole}:${input.teamId}`)
      .digest('hex')
      .slice(0, 16);

    return {
      etag: `"v${access.contentVersion}-${etagHash}"`,
      payload: {
        stagePosition: input.position,
        contentVersion: access.contentVersion,
        items,
      },
    };
  }

  async getSignedAsset(input: {
    fileId: string;
    teamId: string;
    expMs: number;
    sig: string;
  }) {
    const valid = verifyAssetSignature({
      fileId: input.fileId,
      teamId: input.teamId,
      expMs: input.expMs,
      sig: input.sig,
      secret: this.env.ASSET_SIGNING_SECRET,
    });

    if (!valid) {
      throw new AppError(403, 'INVALID_ASSET_SIGNATURE', 'Asset link is invalid or expired');
    }

    const asset = await this.storage.getFile(input.fileId);
    if (!asset) {
      throw new AppError(404, 'ASSET_NOT_FOUND', 'Asset not found');
    }
    return asset;
  }

  async createEvidence(input: {
    actorId: string;
    actorRole: string;
    ip: string;
    stageId: string;
    data: Parameters<EvidenceRepo['createEvidenceItem']>[0];
  }) {
    const item = await this.repo.createEvidenceItem(input.data);
    await this.repo.appendAuditLog({
      actorId: input.actorId,
      actorRole: input.actorRole,
      action: 'admin.evidence.create',
      targetType: 'evidence_item',
      targetId: item.id,
      meta: { stageId: input.stageId },
      ip: input.ip,
    });
    return item;
  }

  async updateEvidence(input: {
    actorId: string;
    actorRole: string;
    ip: string;
    id: string;
    expectedVersion: number;
    patch: Parameters<EvidenceRepo['updateEvidenceItemOptimistic']>[2];
  }) {
    const res = await this.repo.updateEvidenceItemOptimistic(
      input.id,
      input.expectedVersion,
      input.patch,
    );
    if (res.conflict) {
      throw new AppError(
        409,
        'VERSION_CONFLICT',
        'Evidence item was modified concurrently; refresh and retry with latest If-Match version',
      );
    }
    if (!res.item) {
      throw new AppError(404, 'EVIDENCE_NOT_FOUND', 'Evidence item not found');
    }

    await this.repo.appendAuditLog({
      actorId: input.actorId,
      actorRole: input.actorRole,
      action: 'admin.evidence.update',
      targetType: 'evidence_item',
      targetId: input.id,
      meta: { version: res.item.version },
      ip: input.ip,
    });
    return res.item;
  }

  async deleteEvidence(input: { actorId: string; actorRole: string; ip: string; id: string }) {
    const ok = await this.repo.deleteEvidenceItem(input.id);
    if (!ok) throw new AppError(404, 'EVIDENCE_NOT_FOUND', 'Evidence item not found');
    await this.repo.appendAuditLog({
      actorId: input.actorId,
      actorRole: input.actorRole,
      action: 'admin.evidence.delete',
      targetType: 'evidence_item',
      targetId: input.id,
      meta: {},
      ip: input.ip,
    });
  }

  async reorderEvidence(input: {
    actorId: string;
    actorRole: string;
    ip: string;
    stageId: string;
    orderedIds: string[];
  }) {
    await this.repo.reorderEvidence(input.stageId, input.orderedIds);
    await this.repo.appendAuditLog({
      actorId: input.actorId,
      actorRole: input.actorRole,
      action: 'admin.evidence.reorder',
      targetType: 'stage',
      targetId: input.stageId,
      meta: { count: input.orderedIds.length },
      ip: input.ip,
    });
  }

  async upsertAnswerFields(input: {
    actorId: string;
    actorRole: string;
    ip: string;
    stageId: string;
    fields: Array<{
      key: string;
      label: string;
      points: number;
      matchType: 'exact' | 'set' | 'ordered_set';
      answers: Array<string | string[]>;
      position: number;
    }>;
  }) {
    const hashedFields = input.fields.map((f) => ({
      key: f.key,
      label: f.label,
      points: f.points,
      matchType: f.matchType,
      answerHmac: computeFieldHmacs(f.matchType, f.answers, this.env.ANSWER_HMAC_PEPPER),
      position: f.position,
    }));

    const saved = await this.repo.upsertAnswerFields(input.stageId, hashedFields);
    await this.repo.appendAuditLog({
      actorId: input.actorId,
      actorRole: input.actorRole,
      action: 'admin.answer_fields.upsert',
      targetType: 'stage',
      targetId: input.stageId,
      meta: { keys: saved.map((s) => s.key) },
      ip: input.ip,
    });

    return saved.map((s) => ({
      id: s.id,
      key: s.key,
      label: s.label,
      points: s.points,
      matchType: s.matchType,
      position: s.position,
      variantCount: s.answerHmac.length,
    }));
  }

  async addAnswerVariants(input: {
    actorId: string;
    actorRole: string;
    ip: string;
    fieldId: string;
    variants: Array<string | string[]>;
  }) {
    // Default to exact/set based on existing field; compute using exact if string, set if array
    const hmacs = input.variants.map((v) =>
      Array.isArray(v)
        ? computeFieldHmacs('set', [v], this.env.ANSWER_HMAC_PEPPER)[0]!
        : hmacExactAnswer(v, this.env.ANSWER_HMAC_PEPPER),
    );
    const updated = await this.repo.appendAnswerVariants(input.fieldId, hmacs);
    if (!updated) throw new AppError(404, 'ANSWER_FIELD_NOT_FOUND', 'Answer field not found');

    await this.repo.appendAuditLog({
      actorId: input.actorId,
      actorRole: input.actorRole,
      action: 'admin.answer_fields.add_variants',
      targetType: 'answer_field',
      targetId: input.fieldId,
      meta: { addedCount: hmacs.length },
      ip: input.ip,
    });
  }

  async upsertHints(input: {
    actorId: string;
    actorRole: string;
    ip: string;
    stageId: string;
    hints: Array<{
      level: number;
      text: string;
      costPoints: number;
      cooldownSeconds: number;
    }>;
  }) {
    await this.repo.upsertHints(input.stageId, input.hints);
    await this.repo.appendAuditLog({
      actorId: input.actorId,
      actorRole: input.actorRole,
      action: 'admin.hints.upsert',
      targetType: 'stage',
      targetId: input.stageId,
      meta: { levels: input.hints.map((h) => h.level) },
      ip: input.ip,
    });
  }

  async setExitCode(input: {
    actorId: string;
    actorRole: string;
    ip: string;
    missionId: string;
    exitCode: string;
  }) {
    const hmac = hmacExactAnswer(input.exitCode, this.env.ANSWER_HMAC_PEPPER);
    const ok = await this.repo.setMissionExitCodeHmac(input.missionId, hmac);
    if (!ok) throw new AppError(404, 'MISSION_NOT_FOUND', 'Mission not found');

    await this.repo.appendAuditLog({
      actorId: input.actorId,
      actorRole: input.actorRole,
      action: 'admin.mission.set_exit_code',
      targetType: 'mission',
      targetId: input.missionId,
      meta: {},
      ip: input.ip,
    });
  }

  async publishContent(input: {
    actorId: string;
    actorRole: string;
    ip: string;
    missionId: string;
  }) {
    try {
      const contentVersion = await this.repo.publishMissionContent(
        input.missionId,
        input.actorId,
      );
      await this.invalidateStageCaches(input.missionId, contentVersion - 1);
      await this.repo.appendAuditLog({
        actorId: input.actorId,
        actorRole: input.actorRole,
        action: 'admin.content.publish',
        targetType: 'mission',
        targetId: input.missionId,
        meta: { contentVersion },
        ip: input.ip,
      });
      return { missionId: input.missionId, contentVersion };
    } catch (err) {
      if (err instanceof Error && err.message === 'MISSION_NOT_FOUND') {
        throw new AppError(404, 'MISSION_NOT_FOUND', 'Mission not found');
      }
      throw err;
    }
  }

  async rollbackContent(input: {
    actorId: string;
    actorRole: string;
    ip: string;
    missionId: string;
    version: number;
  }) {
    try {
      const contentVersion = await this.repo.rollbackMissionContent(
        input.missionId,
        input.version,
      );
      await this.invalidateStageCaches(input.missionId, contentVersion - 1);
      await this.repo.appendAuditLog({
        actorId: input.actorId,
        actorRole: input.actorRole,
        action: 'admin.content.rollback',
        targetType: 'mission',
        targetId: input.missionId,
        meta: { rolledBackTo: input.version, contentVersion },
        ip: input.ip,
      });
      return { missionId: input.missionId, contentVersion };
    } catch (err) {
      if (err instanceof Error) {
        if (err.message === 'MISSION_NOT_FOUND') {
          throw new AppError(404, 'MISSION_NOT_FOUND', 'Mission not found');
        }
        if (err.message === 'SNAPSHOT_NOT_FOUND') {
          throw new AppError(404, 'SNAPSHOT_NOT_FOUND', 'Content snapshot version not found');
        }
      }
      throw err;
    }
  }

  private async invalidateStageCaches(missionId: string, oldVersion: number): Promise<void> {
    const keys = [1, 2, 3, 4, 5].map((pos) => evidenceCacheKey(missionId, oldVersion, pos));
    try {
      await this.redis.del(...keys);
    } catch {
      // Non-fatal
    }
  }
}
