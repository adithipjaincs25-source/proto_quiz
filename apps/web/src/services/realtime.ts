import { ref } from 'vue';
import { API_BASE, apiClient } from '@/api/client';

export interface RealtimeEvent {
  id: string;
  channel: string;
  type: string;
  teamId?: string;
  payload: unknown;
  ts: string;
}

export type RealtimeListener = (ev: RealtimeEvent) => void;
export type ConnectionMode = 'disconnected' | 'connecting' | 'sse' | 'polling';

export class RealtimeService {
  private es: EventSource | null = null;
  private pollTimer: number | null = null;
  private reconnectTimer: number | null = null;
  private lastEventId = '';
  private errorCount = 0;
  private listeners = new Set<RealtimeListener>();
  public readonly mode = ref<ConnectionMode>('disconnected');

  constructor(private readonly fetchFn: typeof fetch = fetch) {}

  get currentLastEventId(): string {
    return this.lastEventId;
  }

  subscribe(listener: RealtimeListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  emitLocal(ev: RealtimeEvent): void {
    if (ev.id) this.lastEventId = ev.id;
    for (const fn of this.listeners) fn(ev);
  }

  connect(): void {
    if (this.es || this.pollTimer !== null) return;
    if (typeof EventSource === 'undefined') {
      this.startPolling();
      return;
    }

    this.mode.value = 'connecting';
    const qs = this.lastEventId ? `?lastEventId=${encodeURIComponent(this.lastEventId)}` : '';
    const es = new EventSource(`${API_BASE}/events${qs}`, { withCredentials: true });
    this.es = es;

    es.onopen = () => {
      this.errorCount = 0;
      this.mode.value = 'sse';
    };

    const handleMessage = (event: MessageEvent) => {
      this.errorCount = 0;
      this.mode.value = 'sse';
      if (event.lastEventId) {
        this.lastEventId = event.lastEventId;
      }
      try {
        const parsed = JSON.parse(event.data) as RealtimeEvent;
        this.emitLocal(parsed);
      } catch {
        // Ignore malformed frame
      }
    };

    es.onmessage = handleMessage;
    for (const evType of [
      'mission.live',
      'mission.paused',
      'mission.ended',
      'mission.lockdown',
      'mission.announcement',
      'team.member_joined',
      'team.member_left',
      'team.ready_changed',
      'team.roles_changed',
      'team.renamed',
      'team.notes_updated',
      'team.board_updated',
      'team.finding_received',
      'team.chat_message',
      'team.timeline_updated',
      'team.suspects_updated',
    ]) {
      es.addEventListener(evType, handleMessage as EventListener);
    }

    es.addEventListener('reconnect', () => {
      this.disconnect();
      const delay = 400 + Math.floor(Math.random() * 800);
      this.reconnectTimer = window.setTimeout(() => {
        this.reconnectTimer = null;
        this.connect();
      }, delay);
    });

    es.onerror = () => {
      this.errorCount++;
      if (this.errorCount >= 3) {
        this.disconnect();
        this.startPolling();
      }
    };
  }

  async pollOnce(): Promise<void> {
    const qs = this.lastEventId ? `?since=${encodeURIComponent(this.lastEventId)}` : '';
    const res =
      this.fetchFn === fetch
        ? await apiClient.rawRequest<{ events: RealtimeEvent[] }>(`/events/poll${qs}`, 'GET')
        : await this.fetchFn(`${API_BASE}/events/poll${qs}`, {
            method: 'GET',
            credentials: 'include',
          }).then((r) => r.json() as Promise<{ events: RealtimeEvent[] }>);

    for (const ev of res.events) {
      this.emitLocal(ev);
    }
  }

  private startPolling(): void {
    if (this.pollTimer !== null) return;
    this.mode.value = 'polling';
    this.pollTimer = window.setInterval(() => {
      void this.pollOnce().catch(() => undefined);
    }, 3000);
  }

  disconnect(): void {
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.es) {
      this.es.close();
      this.es = null;
    }
    if (this.pollTimer !== null) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
    this.mode.value = 'disconnected';
  }
}

export const realtimeService = new RealtimeService();
