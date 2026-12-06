export class AsyncWriteQueue<T> {
  private buffer: T[] = [];
  private timer: NodeJS.Timeout | null = null;
  private flushing = false;

  constructor(
    private readonly flushFn: (batch: T[]) => Promise<void>,
    private readonly options: {
      flushIntervalMs?: number;
      maxBatchSize?: number;
      maxBufferSize?: number;
    } = {},
  ) {}

  get depth(): number {
    return this.buffer.length;
  }

  start(): void {
    if (this.timer) return;
    const interval = this.options.flushIntervalMs ?? 500;
    this.timer = setInterval(() => {
      void this.flush().catch(() => undefined);
    }, interval);
    this.timer.unref();
  }

  enqueue(item: T): boolean {
    const maxBuffer = this.options.maxBufferSize ?? 2000;
    if (this.buffer.length >= maxBuffer) {
      // Bounded memory: drop oldest if saturated
      this.buffer.shift();
    }
    this.buffer.push(item);

    const maxBatch = this.options.maxBatchSize ?? 200;
    if (this.buffer.length >= maxBatch) {
      void this.flush().catch(() => undefined);
    }
    return true;
  }

  async flush(): Promise<number> {
    if (this.flushing || this.buffer.length === 0) return 0;
    this.flushing = true;
    const batch = this.buffer.splice(0, this.options.maxBatchSize ?? 200);
    try {
      await this.flushFn(batch);
      return batch.length;
    } finally {
      this.flushing = false;
    }
  }

  async shutdown(): Promise<void> {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    while (this.buffer.length > 0) {
      await this.flush();
    }
  }
}
