import type { Env } from '@/config/env.js';
import { AppError } from '@/lib/errors.js';
import type { RedisLike } from '@/plugins/redis.js';

export interface AiCallRequest {
  system: string;
  userMessage: string;
  maxTokens?: number;
}

export interface AiCallResult {
  text: string;
  tokensIn: number;
  tokensOut: number;
}

export type FetchLike = typeof fetch;

const CIRCUIT_FAILURE_THRESHOLD = 5;
const CIRCUIT_OPEN_MS = 60_000;

export class AiClient {
  private consecutiveFailures = 0;
  private circuitOpenedAt = 0;

  constructor(
    private readonly env: Pick<
      Env,
      'AI_ENABLED' | 'ANTHROPIC_API_KEY' | 'AI_DAILY_BUDGET_CALLS' | 'AI_MODEL'
    >,
    private readonly redis: RedisLike,
    private readonly fetchFn: FetchLike = fetch,
  ) {}

  isAvailable(): boolean {
    return Boolean(this.env.AI_ENABLED && this.env.ANTHROPIC_API_KEY);
  }

  private assertNotCircuitOpen(): void {
    if (this.consecutiveFailures >= CIRCUIT_FAILURE_THRESHOLD) {
      if (Date.now() - this.circuitOpenedAt < CIRCUIT_OPEN_MS) {
        throw new AppError(503, 'AI_CIRCUIT_OPEN', 'AI service is temporarily unavailable');
      }
      // Half-open retry
      this.consecutiveFailures = 0;
    }
  }

  async checkAndConsumeDailyBudget(): Promise<void> {
    if (this.env.AI_DAILY_BUDGET_CALLS <= 0) {
      throw new AppError(429, 'AI_BUDGET_EXHAUSTED', 'AI daily budget is exhausted');
    }
    const dayKey = `ai:budget:${new Date().toISOString().slice(0, 10)}`;
    try {
      const count = await this.redis.incr(dayKey);
      if (count === 1) {
        await this.redis.expire(dayKey, 86_400);
      }
      if (count > this.env.AI_DAILY_BUDGET_CALLS) {
        throw new AppError(429, 'AI_BUDGET_EXHAUSTED', 'AI daily budget is exhausted');
      }
    } catch (err) {
      if (err instanceof AppError) throw err;
    }
  }

  async complete(req: AiCallRequest): Promise<AiCallResult> {
    if (!this.isAvailable()) {
      throw new AppError(503, 'AI_DISABLED', 'AI assistant is disabled');
    }

    this.assertNotCircuitOpen();
    await this.checkAndConsumeDailyBudget();

    const maxTokens = Math.min(req.maxTokens ?? 400, 800);
    let lastError: unknown;

    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const res = await this.fetchFn('https://api.anthropic.com/v1/messages', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'x-api-key': this.env.ANTHROPIC_API_KEY!,
            'anthropic-version': '2023-06-01',
          },
          body: JSON.stringify({
            model: this.env.AI_MODEL,
            max_tokens: maxTokens,
            system: req.system,
            messages: [{ role: 'user', content: req.userMessage }],
          }),
          signal: AbortSignal.timeout(10_000),
        });

        if (!res.ok) {
          throw new Error(`Anthropic HTTP ${res.status}`);
        }

        const data = (await res.json()) as {
          content?: Array<{ type?: string; text?: string }>;
          usage?: { input_tokens?: number; output_tokens?: number };
        };

        const text =
          data.content
            ?.filter((c) => c.type === 'text' && typeof c.text === 'string')
            .map((c) => c.text)
            .join('\n') ?? '';

        this.consecutiveFailures = 0;
        return {
          text,
          tokensIn: data.usage?.input_tokens ?? 0,
          tokensOut: data.usage?.output_tokens ?? 0,
        };
      } catch (err) {
        lastError = err;
        if (attempt < 2) {
          await new Promise((r) => setTimeout(r, 150 * 2 ** attempt));
        }
      }
    }

    this.consecutiveFailures++;
    if (this.consecutiveFailures >= CIRCUIT_FAILURE_THRESHOLD) {
      this.circuitOpenedAt = Date.now();
    }

    throw new AppError(
      502,
      'AI_UPSTREAM_ERROR',
      lastError instanceof Error ? lastError.message : 'AI request failed',
    );
  }
}
