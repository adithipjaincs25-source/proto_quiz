import { describe, expect, it } from 'vitest';
import { AiClient } from '@/lib/ai.js';
import { hmacExactAnswer } from '@/lib/answers.js';
import { containsLeakedAnswer } from '@/modules/ai/service.js';
import type { RedisLike } from '@/plugins/redis.js';

class MockRedis implements RedisLike {
  private store = new Map<string, string>();
  async ping(): Promise<string> { return 'PONG'; }
  async quit(): Promise<'OK'> { return 'OK'; }
  async get(key: string): Promise<string | null> { return this.store.get(key) ?? null; }
  async set(key: string, value: string): Promise<'OK'> { this.store.set(key, value); return 'OK'; }
  async del(...keys: string[]): Promise<number> {
    let c = 0;
    for (const k of keys) if (this.store.delete(k)) c++;
    return c;
  }
  async incr(key: string): Promise<number> {
    const next = Number(this.store.get(key) ?? '0') + 1;
    this.store.set(key, String(next));
    return next;
  }
  async expire(): Promise<number> { return 1; }
  async ttl(): Promise<number> { return 60; }
  async publish(): Promise<number> { return 1; }
  async rpush(): Promise<number> { return 1; }
  async ltrim(): Promise<'OK'> { return 'OK'; }
  async lrange(): Promise<string[]> { return []; }
  async zadd(): Promise<number> { return 1; }
  async zrevrange(): Promise<string[]> { return []; }
  async zrevrank(): Promise<number | null> { return null; }
  async zrem(): Promise<number> { return 0; }
  async zcard(): Promise<number> { return 0; }
}

describe('AI client, leak filter, AI-off mode, and budget exhaustion', () => {
  const pepper = 'd'.repeat(32);

  it('rejects calls cleanly when AI_ENABLED=false', async () => {
    const client = new AiClient(
      {
        AI_ENABLED: false,
        ANTHROPIC_API_KEY: undefined,
        AI_DAILY_BUDGET_CALLS: 100,
        AI_MODEL: 'claude-sonnet-4-20250514',
      },
      new MockRedis(),
    );

    expect(client.isAvailable()).toBe(false);
    await expect(
      client.complete({ system: 'sys', userMessage: 'hello' }),
    ).rejects.toMatchObject({ statusCode: 503, code: 'AI_DISABLED' });
  });

  it('detects leaked answers and exit codes in AI output (adversarial prompt protection)', () => {
    const answerHmacs = new Set([
      hmacExactAnswer('FAKEPASS1', pepper),
      hmacExactAnswer('checksum failed', pepper),
      hmacExactAnswer('XYZ99', pepper),
    ]);

    expect(
      containsLeakedAnswer('Sure, the password is FAKEPASS1!', answerHmacs, pepper),
    ).toBe(true);

    expect(
      containsLeakedAnswer('The exit code is XYZ99.', answerHmacs, pepper),
    ).toBe(true);

    expect(
      containsLeakedAnswer('Because the checksum failed, reject C.', answerHmacs, pepper),
    ).toBe(true);

    expect(
      containsLeakedAnswer(
        'Check which Base64 fragment has a Failed checksum badge.',
        answerHmacs,
        pepper,
      ),
    ).toBe(false);
  });

  it('enforces AI_DAILY_BUDGET_CALLS cap', async () => {
    const redis = new MockRedis();
    const fakeFetch = async () =>
      new Response(
        JSON.stringify({
          content: [{ type: 'text', text: 'What do the integrity badges tell you?' }],
          usage: { input_tokens: 50, output_tokens: 15 },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );

    const client = new AiClient(
      {
        AI_ENABLED: true,
        ANTHROPIC_API_KEY: 'sk-ant-test-key',
        AI_DAILY_BUDGET_CALLS: 1,
        AI_MODEL: 'claude-sonnet-4-20250514',
      },
      redis,
      fakeFetch as typeof fetch,
    );

    const first = await client.complete({ system: 'sys', userMessage: 'q1' });
    expect(first.text).toContain('integrity badges');

    await expect(
      client.complete({ system: 'sys', userMessage: 'q2' }),
    ).rejects.toMatchObject({ statusCode: 429, code: 'AI_BUDGET_EXHAUSTED' });
  });
});
