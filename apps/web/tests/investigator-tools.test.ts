import { describe, expect, it } from 'vitest';
import {
  applyClockOffset,
  computeTimeGapMinutes,
  decodeBase64,
  encodeBase64,
  sha256Hex,
} from '@/utils/tools';

describe('investigator browser tools', () => {
  it('applies +6 / -2 / -1 clock offsets and computes time gaps', () => {
    expect(applyClockOffset('02:20', -6)).toBe('02:14');
    expect(applyClockOffset('00:01', -2)).toBe('23:59');
    expect(computeTimeGapMinutes('01:54', '02:14')).toBe(20);
  });

  it('encodes and decodes Base64 Stage 1 fragments', () => {
    expect(decodeBase64('TkVYQQ==')).toBe('NEXA');
    expect(decodeBase64('Q09SUDI=')).toBe('CORP2');
    expect(encodeBase64('NEXACORP2')).toBe('TkVYQUNPUlAy');
  });

  it('computes SHA-256 hex digest', async () => {
    const hash = await sha256Hex('nexacorp');
    expect(hash).toHaveLength(64);
    expect(hash).toMatch(/^[a-f0-9]{64}$/);
  });
});
