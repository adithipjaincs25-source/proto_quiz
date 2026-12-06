/**
 * Bounded per-instance in-memory rate limiter used as fallback when Redis is unavailable.
 * Caps tracked keys at `maxKeys` to prevent memory exhaustion under DDoS.
 */
export class BoundedMemoryRateLimiter {
  private buckets = new Map<string, { count: number; resetAt: number }>();

  constructor(private readonly maxKeys = 10_000) {}

  consume(key: string, max: number, windowMs: number, now = Date.now()): {
    allowed: boolean;
    remaining: number;
    retryAfterSeconds: number;
  } {
    const existing = this.buckets.get(key);
    if (!existing || existing.resetAt <= now) {
      if (this.buckets.size >= this.maxKeys) {
        const oldestKey = this.buckets.keys().next().value;
        if (oldestKey !== undefined) {
          this.buckets.delete(oldestKey);
        }
      }
      this.buckets.set(key, { count: 1, resetAt: now + windowMs });
      return {
        allowed: true,
        remaining: Math.max(0, max - 1),
        retryAfterSeconds: Math.ceil(windowMs / 1000),
      };
    }

    existing.count += 1;
    const allowed = existing.count <= max;
    const retryAfterSeconds = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
    return {
      allowed,
      remaining: Math.max(0, max - existing.count),
      retryAfterSeconds,
    };
  }

  size(): number {
    return this.buckets.size;
  }
}
