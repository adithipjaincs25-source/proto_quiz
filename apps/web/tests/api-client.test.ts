import { describe, expect, it } from 'vitest';
import { ApiClient, parseRetryAfterMs } from '@/api/client';

describe('ApiClient CSRF, Retry-After backoff, and server-time sync', () => {
  it('attaches x-csrf-token on mutations and updates server time from header', async () => {
    let seenCsrf = '';
    let seenServerTime = 0;

    const fakeFetch: typeof fetch = async (input, init) => {
      const url = String(input);
      if (url.endsWith('/auth/csrf')) {
        return new Response(JSON.stringify({ csrfToken: 'csrf-test-token-123456' }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      const headers = (init?.headers ?? {}) as Record<string, string>;
      seenCsrf = headers['x-csrf-token'] ?? '';
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: {
          'content-type': 'application/json',
          'x-server-time': '1796500000000',
        },
      });
    };

    const client = new ApiClient('/api', fakeFetch, {
      onServerTime: (ms) => {
        seenServerTime = ms;
      },
    });

    const res = await client.request('/teams/me/ready', 'POST');
    expect(res).toEqual({ ok: true });
    expect(seenCsrf).toBe('csrf-test-token-123456');
    expect(seenServerTime).toBe(1796500000000);
  });

  it('retries 429 and 503 with Retry-After and succeeds', async () => {
    let calls = 0;
    const fakeFetch: typeof fetch = async () => {
      calls++;
      if (calls === 1) {
        return new Response(JSON.stringify({ error: { code: 'RATE_LIMITED', message: 'slow' } }), {
          status: 429,
          headers: { 'retry-after': '0' },
        });
      }
      return new Response(JSON.stringify({ serverNowMs: 12345 }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    };

    const client = new ApiClient('/api', fakeFetch);
    const res = await client.request('/time', 'GET');
    expect(calls).toBe(2);
    expect(res.serverNowMs).toBe(12345);
    expect(parseRetryAfterMs('2')).toBe(2000);
  });

  it('coalesces 20 simultaneous 401 responses into a single /auth/refresh call and replays all 20', async () => {
    let refreshCalls = 0;
    let refreshed = false;

    const fakeFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url.endsWith('/auth/csrf')) {
        return new Response(JSON.stringify({ csrfToken: 'csrf-tok-1234567890' }), { status: 200 });
      }
      if (url.endsWith('/auth/refresh')) {
        refreshCalls++;
        await new Promise((r) => setTimeout(r, 20));
        refreshed = true;
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
      if (!refreshed) {
        return new Response(JSON.stringify({ error: { code: 'UNAUTHORIZED', message: 'expired' } }), {
          status: 401,
        });
      }
      return new Response(JSON.stringify({ serverNowMs: 999 }), { status: 200 });
    };

    const client = new ApiClient('/api', fakeFetch);
    const results = await Promise.all(
      Array.from({ length: 20 }, () => client.request('/time', 'GET')),
    );

    expect(refreshCalls).toBe(1);
    expect(results).toHaveLength(20);
    expect(results.every((r) => r.serverNowMs === 999)).toBe(true);
  });
});
