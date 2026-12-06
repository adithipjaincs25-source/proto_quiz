import type { ServerResponse } from 'node:http';
import { AppError } from '@/lib/errors.js';
import {
  GLOBAL_EVENT_CHANNEL,
  ORG_EVENT_CHANNEL,
  sseHistoryKey,
  teamChannel,
  type EventEnvelope,
} from '@/lib/events.js';
import type { UserRole } from '@/plugins/auth.js';
import type { RedisLike, RedisSubscriberLike } from '@/plugins/redis.js';

export const PRESENCE_TTL_SECONDS = 45;
export const HEARTBEAT_INTERVAL_MS = 20_000;
export const DEFAULT_MAX_SSE_CONNECTIONS = 1500;

export function presenceKey(teamId: string, userId: string): string {
  return `presence:team:${teamId}:user:${userId}`;
}

export interface SseClient {
  userId: string;
  role: UserRole;
  teamId: string | null;
  channels: Set<string>;
  res: ServerResponse;
}

export class RealtimeHub {
  private readonly clients = new Map<string, SseClient>();
  private readonly channelSubscribers = new Map<string, Set<SseClient>>();
  private readonly throttleTimers = new Map<string, number>();
  private heartbeatTimer: NodeJS.Timeout | null = null;
  private subscriber: RedisSubscriberLike | null = null;

  constructor(
    private readonly redis: RedisLike,
    private readonly maxConnections = DEFAULT_MAX_SSE_CONNECTIONS,
  ) {}

  get connectionCount(): number {
    return this.clients.size;
  }

  authorizeChannels(role: UserRole, teamId: string | null): string[] {
    const channels = [GLOBAL_EVENT_CHANNEL];
    if (teamId) {
      channels.push(teamChannel(teamId));
    }
    if (role === 'organizer' || role === 'admin' || role === 'judge') {
      channels.push(ORG_EVENT_CHANNEL);
    }
    return channels;
  }

  async startSubscriber(): Promise<void> {
    if (this.subscriber || !this.redis.duplicate) return;
    try {
      const sub = this.redis.duplicate();
      this.subscriber = sub;
      await sub.subscribe(GLOBAL_EVENT_CHANNEL, ORG_EVENT_CHANNEL);
      sub.on('message', (channel, message) => {
        try {
          const envelope = JSON.parse(message) as EventEnvelope;
          this.dispatchToLocalClients(channel, envelope);
        } catch {
          // Ignore malformed pub/sub message
        }
      });
    } catch {
      this.subscriber = null;
    }
  }

  startHeartbeat(): void {
    if (this.heartbeatTimer) return;
    this.heartbeatTimer = setInterval(() => {
      for (const client of this.clients.values()) {
        this.writeRaw(client, ': heartbeat\n\n');
        if (client.teamId) {
          void this.refreshPresence(client.teamId, client.userId);
        }
      }
    }, HEARTBEAT_INTERVAL_MS);
    this.heartbeatTimer.unref();
  }

  async refreshPresence(teamId: string, userId: string): Promise<void> {
    try {
      await this.redis.set(presenceKey(teamId, userId), '1', 'EX', PRESENCE_TTL_SECONDS);
    } catch {
      // Non-fatal
    }
  }

  async isUserOnline(teamId: string, userId: string): Promise<boolean> {
    try {
      return (await this.redis.get(presenceKey(teamId, userId))) === '1';
    } catch {
      return false;
    }
  }

  shouldThrottle(key: string, windowMs: number, nowMs = Date.now()): boolean {
    const last = this.throttleTimers.get(key) ?? 0;
    if (nowMs - last < windowMs) {
      return true;
    }
    this.throttleTimers.set(key, nowMs);
    return false;
  }

  async registerClient(params: {
    userId: string;
    role: UserRole;
    teamId: string | null;
    res: ServerResponse;
    lastEventId?: string | undefined;
  }): Promise<SseClient> {
    if (this.clients.size >= this.maxConnections && !this.clients.has(params.userId)) {
      throw new AppError(503, 'SSE_CAPACITY_REACHED', 'Realtime connection limit reached');
    }

    // One stream per user: close existing connection if reconnecting
    const existing = this.clients.get(params.userId);
    if (existing) {
      this.removeClient(existing);
      try {
        existing.res.end();
      } catch {
        // Ignore
      }
    }

    const authorizedChannels = this.authorizeChannels(params.role, params.teamId);
    const client: SseClient = {
      userId: params.userId,
      role: params.role,
      teamId: params.teamId,
      channels: new Set(authorizedChannels),
      res: params.res,
    };

    this.clients.set(params.userId, client);
    for (const ch of authorizedChannels) {
      let set = this.channelSubscribers.get(ch);
      if (!set) {
        set = new Set();
        this.channelSubscribers.set(ch, set);
      }
      set.add(client);
    }

    if (params.teamId) {
      await this.refreshPresence(params.teamId, params.userId);
    }

    // Replay missed events if Last-Event-ID is provided
    if (params.lastEventId) {
      const missed = await this.getMissedEvents(authorizedChannels, params.lastEventId);
      for (const ev of missed) {
        this.sendEvent(client, ev);
      }
    }

    return client;
  }

  removeClient(client: SseClient): void {
    if (this.clients.get(client.userId) === client) {
      this.clients.delete(client.userId);
    }
    for (const ch of client.channels) {
      const set = this.channelSubscribers.get(ch);
      if (set) {
        set.delete(client);
        if (set.size === 0) {
          this.channelSubscribers.delete(ch);
        }
      }
    }
  }

  dispatchToLocalClients(channel: string, envelope: EventEnvelope): void {
    const subscribers = this.channelSubscribers.get(channel);
    if (!subscribers) return;
    for (const client of subscribers) {
      this.sendEvent(client, envelope);
    }
  }

  sendEvent(client: SseClient, envelope: EventEnvelope): void {
    const frame = `id: ${envelope.id}\nevent: ${envelope.type}\ndata: ${JSON.stringify(envelope)}\n\n`;
    this.writeRaw(client, frame);
  }

  private writeRaw(client: SseClient, chunk: string): void {
    if (client.res.writableEnded || client.res.destroyed) {
      this.removeClient(client);
      return;
    }

    const ok = client.res.write(chunk);
    if (!ok && client.res.writableLength > 262_144) {
      // Backpressure guard: drop slow client and force reconnect
      this.removeClient(client);
      try {
        client.res.destroy();
      } catch {
        // Ignore
      }
    }
  }

  async getMissedEvents(channels: string[], sinceId: string): Promise<EventEnvelope[]> {
    const collected: EventEnvelope[] = [];
    for (const ch of channels) {
      try {
        const rawList = await this.redis.lrange(sseHistoryKey(ch), 0, -1);
        for (const item of rawList) {
          const parsed = JSON.parse(item) as EventEnvelope;
          if (!sinceId || parsed.id > sinceId) {
            collected.push(parsed);
          }
        }
      } catch {
        // Non-fatal
      }
    }
    collected.sort((a, b) => a.id.localeCompare(b.id));
    return collected;
  }

  async closeAll(): Promise<void> {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    for (const client of this.clients.values()) {
      try {
        client.res.write('event: reconnect\ndata: {"reason":"shutdown"}\n\n');
        client.res.end();
      } catch {
        // Ignore
      }
    }
    this.clients.clear();
    this.channelSubscribers.clear();
    if (this.subscriber) {
      try {
        await this.subscriber.quit();
      } catch {
        // Ignore
      }
      this.subscriber = null;
    }
  }
}
