import type { RedisLike } from '@/plugins/redis.js';

export type TeamEventType =
  | 'team.member_joined'
  | 'team.member_left'
  | 'team.ready_changed'
  | 'team.roles_changed'
  | 'team.renamed'
  | 'team.notes_updated'
  | 'team.board_updated'
  | 'team.finding_received'
  | 'team.chat_message'
  | 'team.timeline_updated'
  | 'team.suspects_updated'
  | 'team.presence_changed';

export interface EventEnvelope<T = unknown> {
  id: string;
  channel: string;
  type: string;
  teamId?: string;
  payload: T;
  ts: string;
}

export function teamChannel(teamId: string): string {
  return `team:${teamId}`;
}

export const GLOBAL_EVENT_CHANNEL = 'mission';
export const ORG_EVENT_CHANNEL = 'org';
export const PUBLIC_FEED_CHANNEL = 'feed:public';

const HISTORY_MAX_EVENTS = 200;
const HISTORY_TTL_SECONDS = 600; // 10 minutes

let eventSeq = 0;
function nextEventId(): string {
  eventSeq = (eventSeq + 1) % 1_000_000;
  return `${Date.now()}-${String(eventSeq).padStart(6, '0')}`;
}

export function sseHistoryKey(channel: string): string {
  return `sse:history:${channel}`;
}

export class EventBus {
  constructor(private readonly redis: RedisLike) {}

  private async publishToChannel<T>(
    channel: string,
    type: string,
    payload: T,
    teamId?: string,
  ): Promise<EventEnvelope<T>> {
    const envelope: EventEnvelope<T> = {
      id: nextEventId(),
      channel,
      type,
      ...(teamId ? { teamId } : {}),
      payload,
      ts: new Date().toISOString(),
    };
    const serialized = JSON.stringify(envelope);

    try {
      const histKey = sseHistoryKey(channel);
      await this.redis.rpush(histKey, serialized);
      await this.redis.ltrim(histKey, -HISTORY_MAX_EVENTS, -1);
      await this.redis.expire(histKey, HISTORY_TTL_SECONDS);
      await this.redis.publish(channel, serialized);
    } catch {
      // Best-effort pub/sub; DB remains source of truth
    }

    return envelope;
  }

  async publishTeamEvent<T>(
    teamId: string,
    type: TeamEventType | string,
    payload: T,
  ): Promise<EventEnvelope<T>> {
    return this.publishToChannel(teamChannel(teamId), type, payload, teamId);
  }

  async publishGlobalEvent<T>(type: string, payload: T): Promise<EventEnvelope<T>> {
    return this.publishToChannel(GLOBAL_EVENT_CHANNEL, type, payload);
  }

  async publishOrgEvent<T>(type: string, payload: T): Promise<EventEnvelope<T>> {
    return this.publishToChannel(ORG_EVENT_CHANNEL, type, payload);
  }

  async publishPublicFeedEvent<T>(type: string, payload: T): Promise<EventEnvelope<T>> {
    return this.publishToChannel(PUBLIC_FEED_CHANNEL, type, payload);
  }
}
