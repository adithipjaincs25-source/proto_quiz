import crypto from 'node:crypto';

const DASH_VARIANTS_RE = /[\u2010-\u2015\u2212]/g;
const SINGLE_DIGIT_TIME_RE = /^(\d):(\d{2})$/;

export function normalizeAnswer(raw: string): string {
  const cleaned = raw
    .replace(DASH_VARIANTS_RE, '-')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();

  const timeMatch = SINGLE_DIGIT_TIME_RE.exec(cleaned);
  if (timeMatch) {
    return `0${timeMatch[1]}:${timeMatch[2]}`;
  }
  return cleaned;
}

export function hmacNormalized(normalized: string, pepper: string): string {
  return crypto.createHmac('sha256', pepper).update(normalized, 'utf8').digest('hex');
}

export function hmacExactAnswer(raw: string, pepper: string): string {
  return hmacNormalized(normalizeAnswer(raw), pepper);
}

export function hmacSetAnswer(items: string[], pepper: string, ordered: boolean): string {
  const normalizedItems = items.map(normalizeAnswer).filter(Boolean);
  const arranged = ordered ? normalizedItems : [...normalizedItems].sort();
  return hmacNormalized(arranged.join('|'), pepper);
}

export function computeFieldHmacs(
  matchType: 'exact' | 'set' | 'ordered_set',
  acceptedValues: Array<string | string[]>,
  pepper: string,
): string[] {
  return acceptedValues.map((val) => {
    if (matchType === 'exact') {
      return hmacExactAnswer(Array.isArray(val) ? val.join(' ') : val, pepper);
    }
    const list = Array.isArray(val)
      ? val
      : val
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);
    return hmacSetAnswer(list, pepper, matchType === 'ordered_set');
  });
}
