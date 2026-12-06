import { describe, expect, it } from 'vitest';
import { resolveNotesConflict } from '../src/utils/notes-merge.js';
import {
  applyClockOffset,
  computeTimeGapMinutes,
  decodeBase64,
  encodeBase64,
} from '../src/utils/tools.js';

describe('notes conflict merge logic', () => {
  it('keeps local notes while adopting server version for retry', () => {
    const res = resolveNotesConflict({
      strategy: 'keep_mine',
      mine: 'Local clue A',
      theirs: 'Partner clue B',
      theirVersion: 7,
    });
    expect(res).toEqual({
      content: 'Local clue A',
      nextVersion: 7,
    });
  });

  it('takes server notes and version', () => {
    const res = resolveNotesConflict({
      strategy: 'take_theirs',
      mine: 'Local clue A',
      theirs: 'Partner clue B',
      theirVersion: 4,
    });
    expect(res).toEqual({
      content: 'Partner clue B',
      nextVersion: 4,
    });
  });

  it('combines mine and theirs with a clear separator when different', () => {
    const res = resolveNotesConflict({
      strategy: 'combine',
      mine: '  Server log at 14:22  ',
      theirs: 'CCTV at 14:15',
      theirVersion: 9,
    });
    expect(res.nextVersion).toBe(9);
    expect(res.content).toBe('CCTV at 14:15\n\n--- Merged Local Edits ---\nServer log at 14:22');
  });

  it('deduplicates identical trimmed content when combining', () => {
    const res = resolveNotesConflict({
      strategy: 'combine',
      mine: 'Same note ',
      theirs: ' Same note',
      theirVersion: 3,
    });
    expect(res).toEqual({
      content: 'Same note',
      nextVersion: 3,
    });
  });

  it('returns the non-empty side when one side is blank during combine', () => {
    const res = resolveNotesConflict({
      strategy: 'combine',
      mine: '   ',
      theirs: 'Partner only',
      theirVersion: 2,
    });
    expect(res).toEqual({
      content: 'Partner only',
      nextVersion: 2,
    });
  });
});

describe('clock offset math and time-difference helper', () => {
  it('corrects server (+6 min -> -6), building (-2 min -> +2), and CCTV (-1 min -> +1)', () => {
    expect(applyClockOffset('14:26', -6)).toBe('14:20');
    expect(applyClockOffset('14:18', 2)).toBe('14:20');
    expect(applyClockOffset('14:19', 1)).toBe('14:20');
  });

  it('handles midnight wraparound forward and backward', () => {
    expect(applyClockOffset('00:03', -6)).toBe('23:57');
    expect(applyClockOffset('23:59', 2)).toBe('00:01');
  });

  it('returns null for invalid HH:MM strings', () => {
    expect(applyClockOffset('25:00', 0)).toBeNull();
    expect(applyClockOffset('12:60', 0)).toBeNull();
    expect(applyClockOffset('not-a-time', 5)).toBeNull();
  });

  it('computes signed minute gaps accurately', () => {
    expect(computeTimeGapMinutes('14:15', '14:42')).toBe(27);
    expect(computeTimeGapMinutes('14:42', '14:15')).toBe(-27);
    expect(computeTimeGapMinutes('invalid', '14:15')).toBeNull();
  });
});

describe('Base64 encode/decode edge cases', () => {
  it('round-trips ASCII and multi-byte UTF-8 characters', () => {
    const samples = [
      '',
      'NexaCorp-2026',
      'Agent 🔍 UTF-8 — café naïve 日本語',
    ];
    for (const sample of samples) {
      const encoded = encodeBase64(sample);
      expect(decodeBase64(encoded)).toBe(sample);
    }
  });

  it('trims surrounding whitespace before decoding', () => {
    const encoded = encodeBase64('hello world');
    expect(decodeBase64(`  ${encoded}\n`)).toBe('hello world');
  });

  it('throws cleanly on malformed Base64 input', () => {
    expect(() => decodeBase64('!!!not-base64!!!')).toThrow();
  });
});
