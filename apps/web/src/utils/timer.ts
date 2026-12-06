export function computeClockOffsetMs(serverNowMs: number, clientNowMs = Date.now()): number {
  return serverNowMs - clientNowMs;
}

export function getAuthoritativeNowMs(offsetMs: number, clientNowMs = Date.now()): number {
  return clientNowMs + offsetMs;
}

export function computeRemainingSeconds(
  endsAtIso: string | null,
  offsetMs: number,
  pausedAtIso?: string | null,
  clientNowMs = Date.now(),
): number {
  if (!endsAtIso) return 0;
  const endsMs = Date.parse(endsAtIso);
  if (Number.isNaN(endsMs)) return 0;

  const refNowMs = pausedAtIso ? Date.parse(pausedAtIso) : getAuthoritativeNowMs(offsetMs, clientNowMs);
  return Math.max(0, Math.floor((endsMs - refNowMs) / 1000));
}

export function formatCountdown(totalSeconds: number): string {
  const clamped = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function launchJitterMs(maxMs = 1500): number {
  return Math.floor(Math.random() * (maxMs + 1));
}
