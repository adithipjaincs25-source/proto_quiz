import { describe, expect, it } from 'vitest';
import {
  computeClockOffsetMs,
  computeRemainingSeconds,
  formatCountdown,
  launchJitterMs,
} from '@/utils/timer';

describe('server-authoritative timer utilities', () => {
  it('computes clock offset and remaining seconds accurately', () => {
    const clientNow = 1_000_000;
    const serverNow = 1_005_000; // server is +5s ahead of client
    const offset = computeClockOffsetMs(serverNow, clientNow);
    expect(offset).toBe(5000);

    const endsAt = new Date(serverNow + 120_000).toISOString();
    expect(computeRemainingSeconds(endsAt, offset, null, clientNow)).toBe(120);
    expect(formatCountdown(120)).toBe('02:00');
  });

  it('freezes remaining time at pausedAt when paused', () => {
    const pausedAt = '2026-12-06T10:10:00.000Z';
    const endsAt = '2026-12-06T10:45:00.000Z';
    expect(computeRemainingSeconds(endsAt, 0, pausedAt, Date.now() + 999_999)).toBe(35 * 60);
  });

  it('bounds launch jitter between 0 and 1500 ms', () => {
    for (let i = 0; i < 50; i++) {
      const j = launchJitterMs(1500);
      expect(j).toBeGreaterThanOrEqual(0);
      expect(j).toBeLessThanOrEqual(1500);
    }
  });
});
