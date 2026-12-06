export function jitterTtlSeconds(baseSeconds: number, maxJitterSeconds = 10): number {
  const jitter = Math.floor(Math.random() * (maxJitterSeconds + 1));
  return baseSeconds + jitter;
}

export class SingleFlightCache {
  private readonly l1 = new Map<string, { expiresAt: number; value: unknown }>();
  private readonly inflight = new Map<string, Promise<unknown>>();
  public hits = 0;
  public misses = 0;

  getL1<T>(key: string): T | undefined {
    const entry = this.l1.get(key);
    if (!entry) return undefined;
    if (entry.expiresAt <= Date.now()) {
      this.l1.delete(key);
      return undefined;
    }
    this.hits++;
    return entry.value as T;
  }

  setL1<T>(key: string, value: T, ttlMs: number): void {
    // Bound L1 cache size to avoid unbounded memory growth
    if (this.l1.size >= 1000) {
      const firstKey = this.l1.keys().next().value;
      if (firstKey !== undefined) this.l1.delete(firstKey);
    }
    this.l1.set(key, { expiresAt: Date.now() + ttlMs, value });
  }

  invalidatePrefix(prefix: string): void {
    for (const k of this.l1.keys()) {
      if (k.startsWith(prefix)) this.l1.delete(k);
    }
  }

  /**
   * Coalesces concurrent misses for the same key into a single loader execution.
   */
  async getOrLoad<T>(key: string, ttlMs: number, loader: () => Promise<T>): Promise<T> {
    const cached = this.getL1<T>(key);
    if (cached !== undefined) {
      return cached;
    }

    const existingPromise = this.inflight.get(key);
    if (existingPromise) {
      return (await existingPromise) as T;
    }

    this.misses++;
    const promise = (async () => {
      try {
        const value = await loader();
        this.setL1(key, value, ttlMs);
        return value;
      } finally {
        this.inflight.delete(key);
      }
    })();

    this.inflight.set(key, promise);
    return promise;
  }
}
