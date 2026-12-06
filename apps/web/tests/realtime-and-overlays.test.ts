import { describe, expect, it } from 'vitest';
import { RealtimeService, type RealtimeEvent } from '@/services/realtime';
import { getActiveOverlay, resolveResumeStagePosition } from '@/utils/overlays';

describe('overlay state matrix & resume deep-link clamping', () => {
  it('prioritizes disqualified > ended > lockdown > paused > null', () => {
    expect(
      getActiveOverlay({
        missionStatus: 'live',
        lockdown: true,
        teamStatus: 'disqualified',
      }),
    ).toBe('disqualified');

    expect(
      getActiveOverlay({
        missionStatus: 'ended',
        lockdown: true,
        teamStatus: 'playing',
      }),
    ).toBe('ended');

    expect(
      getActiveOverlay({
        missionStatus: 'paused',
        lockdown: true,
        teamStatus: 'playing',
      }),
    ).toBe('lockdown');

    expect(
      getActiveOverlay({
        missionStatus: 'paused',
        lockdown: false,
        teamStatus: 'playing',
      }),
    ).toBe('paused');

    expect(
      getActiveOverlay({
        missionStatus: 'live',
        lockdown: false,
        teamStatus: 'playing',
      }),
    ).toBeNull();
  });

  it('clamps deep links to unlocked stages only', () => {
    const stages = [
      { position: 1, status: 'solved' as const },
      { position: 2, status: 'open' as const },
      { position: 3, status: 'locked' as const },
      { position: 4, status: 'locked' as const },
      { position: 5, status: 'locked' as const },
    ];

    expect(resolveResumeStagePosition(stages, 4)).toBe(2);
    expect(resolveResumeStagePosition(stages, 1)).toBe(1);
    expect(resolveResumeStagePosition(stages)).toBe(2);
  });
});

describe('RealtimeService SSE fallback & Last-Event-ID polling', () => {
  it('falls back to polling when EventSource fails 3 times and tracks lastEventId', async () => {
    const originalEs = globalThis.EventSource;

    class FakeEventSource {
      onopen: (() => void) | null = null;
      onmessage: ((e: MessageEvent) => void) | null = null;
      onerror: (() => void) | null = null;
      addEventListener() {}
      close() {}
      constructor() {
        setTimeout(() => {
          this.onerror?.();
          this.onerror?.();
          this.onerror?.();
        }, 0);
      }
    }

    globalThis.EventSource = FakeEventSource as unknown as typeof EventSource;

    const received: RealtimeEvent[] = [];
    const fakeFetch: typeof fetch = async (input) => {
      expect(String(input)).toContain('/events/poll');
      return new Response(
        JSON.stringify({
          events: [
            {
              id: '100-000001',
              channel: 'mission',
              type: 'mission.live',
              payload: { ok: true },
              ts: new Date().toISOString(),
            },
          ],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    };

    const svc = new RealtimeService(fakeFetch);
    svc.subscribe((ev) => received.push(ev));
    svc.connect();

    await new Promise((r) => setTimeout(r, 25));
    expect(svc.mode.value).toBe('polling');

    await svc.pollOnce();
    expect(svc.currentLastEventId).toBe('100-000001');
    expect(received).toHaveLength(1);
    expect(received[0]!.type).toBe('mission.live');

    svc.disconnect();
    globalThis.EventSource = originalEs;
  });
});
