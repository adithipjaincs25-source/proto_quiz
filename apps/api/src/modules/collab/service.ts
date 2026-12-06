import { AppError } from '@/lib/errors.js';
import { teamChannel, type EventBus } from '@/lib/events.js';
import type { RealtimeHub } from '@/lib/realtime.js';
import { escapeHtml, stripControlChars } from '@/lib/sanitize.js';
import type { RedisLike } from '@/plugins/redis.js';
import { CollabRepo } from './repo.js';

const MAX_NOTES_BYTES = 20 * 1024; // 20 KB
const MAX_BOARD_ITEMS = 200;
const CHAT_RATE_LIMIT_MAX = 10;
const CHAT_RATE_LIMIT_WINDOW_S = 10;

export class CollabService {
  constructor(
    private readonly repo: CollabRepo,
    private readonly redis: RedisLike,
    private readonly eventBus: EventBus,
    private readonly hub: RealtimeHub,
  ) {}

  async getPresence(teamId: string) {
    const members = await this.repo.getTeamMembers(teamId);
    const enriched = await Promise.all(
      members.map(async (m) => ({
        userId: m.userId,
        displayName: m.displayName,
        agentRole: m.agentRole,
        online: await this.hub.isUserOnline(teamId, m.userId),
      })),
    );
    return { members: enriched };
  }

  async getNotes(teamId: string) {
    const row = await this.repo.getNotes(teamId);
    if (!row) return { content: '', version: 0, updatedAt: null };
    return {
      content: row.content,
      version: row.version,
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  async putNotes(input: {
    teamId: string;
    userId: string;
    content: string;
    version: number;
  }) {
    if (Buffer.byteLength(input.content, 'utf8') > MAX_NOTES_BYTES) {
      throw new AppError(413, 'PAYLOAD_TOO_LARGE', 'Notes exceed 20 KB limit');
    }

    const res = await this.repo.saveNotesOptimistic({
      teamId: input.teamId,
      content: input.content,
      expectedVersion: input.version,
      userId: input.userId,
    });

    if (!res.ok) {
      throw new AppError(409, 'VERSION_CONFLICT', 'Notes version conflict', {
        currentContent: res.currentContent,
        currentVersion: res.currentVersion,
      });
    }

    const env = await this.eventBus.publishTeamEvent(input.teamId, 'team.notes_updated', {
      version: res.version,
      updatedBy: input.userId,
    });
    this.hub.dispatchToLocalClients(teamChannel(input.teamId), env);

    return {
      content: res.content,
      version: res.version,
      updatedAt: res.updatedAt.toISOString(),
    };
  }

  async listBoard(teamId: string) {
    const rows = await this.repo.listBoardItems(teamId);
    return {
      items: rows.map((r) => ({
        id: r.id,
        kind: r.kind,
        refEvidenceId: r.refEvidenceId,
        x: r.x,
        y: r.y,
        label: escapeHtml(r.label),
        tag: r.tag,
        version: r.version,
      })),
    };
  }

  async createBoardItem(input: {
    teamId: string;
    kind: string;
    refEvidenceId?: string | null | undefined;
    x: number;
    y: number;
    label: string;
    tag: 'none' | 'verified' | 'partial' | 'failed';
  }) {
    const count = await this.repo.countBoardItems(input.teamId);
    if (count >= MAX_BOARD_ITEMS) {
      throw new AppError(409, 'BOARD_LIMIT_REACHED', 'Maximum of 200 board items reached');
    }

    if (input.refEvidenceId) {
      const unlocked = await this.repo.isEvidenceUnlockedForTeam(
        input.teamId,
        input.refEvidenceId,
      );
      if (!unlocked) {
        throw new AppError(
          403,
          'EVIDENCE_LOCKED',
          'Referenced evidence item does not belong to an unlocked stage',
        );
      }
    }

    const created = await this.repo.createBoardItem({
      teamId: input.teamId,
      kind: stripControlChars(input.kind),
      refEvidenceId: input.refEvidenceId ?? null,
      x: input.x,
      y: input.y,
      label: stripControlChars(input.label),
      tag: input.tag,
    });

    const out = {
      id: created.id,
      kind: created.kind,
      refEvidenceId: created.refEvidenceId,
      x: created.x,
      y: created.y,
      label: escapeHtml(created.label),
      tag: created.tag,
      version: created.version,
    };

    const env = await this.eventBus.publishTeamEvent(input.teamId, 'team.board_updated', {
      action: 'created',
      item: out,
    });
    this.hub.dispatchToLocalClients(teamChannel(input.teamId), env);
    return out;
  }

  async updateBoardItem(input: {
    teamId: string;
    id: string;
    version: number;
    patch: { x?: number; y?: number; label?: string; tag?: 'none' | 'verified' | 'partial' | 'failed' };
  }) {
    const cleanPatch = {
      ...input.patch,
      ...(input.patch.label !== undefined ? { label: stripControlChars(input.patch.label) } : {}),
    };
    const res = await this.repo.updateBoardItemOptimistic(
      input.teamId,
      input.id,
      input.version,
      cleanPatch,
    );
    if (res.notFound) throw new AppError(404, 'BOARD_ITEM_NOT_FOUND', 'Board item not found');
    if (res.conflict) throw new AppError(409, 'VERSION_CONFLICT', 'Board item version conflict');

    const item = res.item!;
    const out = {
      id: item.id,
      kind: item.kind,
      refEvidenceId: item.refEvidenceId,
      x: item.x,
      y: item.y,
      label: escapeHtml(item.label),
      tag: item.tag,
      version: item.version,
    };

    const env = await this.eventBus.publishTeamEvent(input.teamId, 'team.board_updated', {
      action: 'updated',
      item: out,
    });
    this.hub.dispatchToLocalClients(teamChannel(input.teamId), env);
    return out;
  }

  async deleteBoardItem(teamId: string, id: string) {
    const ok = await this.repo.deleteBoardItem(teamId, id);
    if (!ok) throw new AppError(404, 'BOARD_ITEM_NOT_FOUND', 'Board item not found');
    const env = await this.eventBus.publishTeamEvent(teamId, 'team.board_updated', {
      action: 'deleted',
      id,
    });
    this.hub.dispatchToLocalClients(teamChannel(teamId), env);
  }

  async sendFinding(input: {
    teamId: string;
    fromUser: string;
    stageId: string;
    body: string;
  }) {
    const members = await this.repo.getTeamMembers(input.teamId);
    const partner = members.find((m) => m.userId !== input.fromUser);
    if (!partner) {
      throw new AppError(409, 'NO_PARTNER', 'No teammate on your team to receive findings');
    }

    const created = await this.repo.createFinding({
      teamId: input.teamId,
      fromUser: input.fromUser,
      toUser: partner.userId,
      stageId: input.stageId,
      body: stripControlChars(input.body),
    });

    const out = {
      id: created.id,
      fromUser: created.fromUser,
      toUser: created.toUser,
      stageId: created.stageId,
      body: escapeHtml(created.body),
      createdAt: created.createdAt.toISOString(),
    };

    const env = await this.eventBus.publishTeamEvent(input.teamId, 'team.finding_received', out);
    this.hub.dispatchToLocalClients(teamChannel(input.teamId), env);
    return out;
  }

  async listFindings(teamId: string) {
    const rows = await this.repo.listFindings(teamId);
    return rows.map((r) => ({
      id: r.id,
      fromUser: r.fromUser,
      toUser: r.toUser,
      stageId: r.stageId,
      body: escapeHtml(r.body),
      createdAt: r.createdAt.toISOString(),
    }));
  }

  async sendChatMessage(input: { teamId: string; userId: string; body: string }) {
    const rlKey = `chat:rl:${input.userId}`;
    try {
      const count = await this.redis.incr(rlKey);
      if (count === 1) await this.redis.expire(rlKey, CHAT_RATE_LIMIT_WINDOW_S);
      if (count > CHAT_RATE_LIMIT_MAX) {
        throw new AppError(429, 'CHAT_RATE_LIMITED', 'Chat rate limit exceeded (10 msgs / 10s)');
      }
    } catch (err) {
      if (err instanceof AppError) throw err;
    }

    const sanitized = stripControlChars(input.body);
    if (sanitized.length === 0) {
      throw new AppError(400, 'EMPTY_MESSAGE', 'Chat message cannot be empty');
    }

    const created = await this.repo.createChatMessage({
      teamId: input.teamId,
      userId: input.userId,
      body: sanitized,
    });

    const out = {
      id: created.id,
      userId: created.userId,
      displayName: escapeHtml(created.displayName),
      body: escapeHtml(created.body),
      createdAt: created.createdAt.toISOString(),
    };

    const env = await this.eventBus.publishTeamEvent(input.teamId, 'team.chat_message', out);
    this.hub.dispatchToLocalClients(teamChannel(input.teamId), env);
    return out;
  }

  async listChatMessages(teamId: string, cursor?: string, limit = 50) {
    const rows = await this.repo.listChatMessages(
      teamId,
      cursor ? new Date(cursor) : undefined,
      limit,
    );
    const messages = rows.map((r) => ({
      id: r.id,
      userId: r.userId,
      displayName: escapeHtml(r.displayName),
      body: escapeHtml(r.body),
      createdAt: r.createdAt.toISOString(),
    }));
    const nextCursor =
      rows.length === limit ? rows[rows.length - 1]!.createdAt.toISOString() : null;
    return { messages, nextCursor };
  }

  async getTimeline(teamId: string) {
    const row = await this.repo.getTimeline(teamId);
    return {
      entries: (row?.entries as Array<Record<string, unknown>> | undefined) ?? [],
      version: row?.version ?? 0,
    };
  }

  async putTimeline(input: {
    teamId: string;
    userId: string;
    entries: unknown[];
    version: number;
  }) {
    const res = await this.repo.saveTimelineOptimistic({
      teamId: input.teamId,
      entries: input.entries,
      expectedVersion: input.version,
      userId: input.userId,
    });
    if (res.conflict || !res.row) {
      throw new AppError(409, 'VERSION_CONFLICT', 'Timeline version conflict');
    }
    const out = {
      entries: res.row.entries as unknown[],
      version: res.row.version,
    };
    const env = await this.eventBus.publishTeamEvent(
      input.teamId,
      'team.timeline_updated',
      out,
    );
    this.hub.dispatchToLocalClients(teamChannel(input.teamId), env);
    return out;
  }

  async getSuspects(teamId: string) {
    const row = await this.repo.getSuspects(teamId);
    return {
      entries: (row?.entries as Array<Record<string, unknown>> | undefined) ?? [],
      version: row?.version ?? 0,
    };
  }

  async putSuspects(input: {
    teamId: string;
    userId: string;
    entries: unknown[];
    version: number;
  }) {
    const res = await this.repo.saveSuspectsOptimistic({
      teamId: input.teamId,
      entries: input.entries,
      expectedVersion: input.version,
      userId: input.userId,
    });
    if (res.conflict || !res.row) {
      throw new AppError(409, 'VERSION_CONFLICT', 'Suspect matrix version conflict');
    }
    const out = {
      entries: res.row.entries as unknown[],
      version: res.row.version,
    };
    const env = await this.eventBus.publishTeamEvent(
      input.teamId,
      'team.suspects_updated',
      out,
    );
    this.hub.dispatchToLocalClients(teamChannel(input.teamId), env);
    return out;
  }

  async createAnnouncement(input: {
    missionId: string;
    body: string;
    audience: { type: 'all' } | { type: 'teams'; teamIds: string[] };
    createdBy: string;
  }) {
    const created = await this.repo.createAnnouncement({
      ...input,
      body: stripControlChars(input.body),
    });

    const out = {
      id: created.id,
      missionId: created.missionId,
      body: escapeHtml(created.body),
      audience: created.audience,
      createdAt: created.createdAt.toISOString(),
    };

    if (input.audience.type === 'all') {
      const env = await this.eventBus.publishGlobalEvent('mission.announcement', out);
      this.hub.dispatchToLocalClients('mission', env);
    } else {
      for (const tId of input.audience.teamIds) {
        const env = await this.eventBus.publishTeamEvent(tId, 'mission.announcement', out);
        this.hub.dispatchToLocalClients(teamChannel(tId), env);
      }
    }

    return out;
  }

  async listAnnouncements(userId: string) {
    const teamId = await this.repo.getUserTeamId(userId);
    const rows = await this.repo.listAnnouncements(teamId);
    return rows.map((r) => ({
      id: r.id,
      missionId: r.missionId,
      body: escapeHtml(r.body),
      audience: r.audience,
      createdAt: r.createdAt.toISOString(),
    }));
  }

  async setLiveFeedEnabled(enabled: boolean) {
    await this.repo.setLiveFeedEnabled(enabled);
  }

  async getPublicLiveFeed() {
    return this.repo.getPublicLiveFeed();
  }
}
