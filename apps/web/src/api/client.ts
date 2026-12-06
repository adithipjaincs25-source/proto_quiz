import type { ApiPaths, HttpMethod } from '@/api/generated';

export const API_BASE =
  import.meta.env.VITE_API_URL ?? import.meta.env.VITE_API_BASE ?? '/api/r2';

export class ApiClientError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly requestId?: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = 'ApiClientError';
  }
}

export interface ApiClientHooks {
  onServerTime?: (serverNowMs: number) => void;
  onSessionExpired?: () => void;
}

const MUTATING_METHODS = new Set<HttpMethod>(['POST', 'PUT', 'PATCH', 'DELETE']);
const NO_REFRESH_PATHS = new Set([
  '/auth/login',
  '/auth/register',
  '/auth/refresh',
  '/auth/2fa/login',
]);

function readCookie(name: string): string | null {
  if (typeof document === 'undefined') return null;
  const parts = document.cookie.split(';');
  for (const part of parts) {
    const trimmed = part.trim();
    if (trimmed.startsWith(`${name}=`)) {
      return decodeURIComponent(trimmed.slice(name.length + 1));
    }
  }
  return null;
}

export function parseRetryAfterMs(headerValue: string | null): number | null {
  if (!headerValue) return null;
  const seconds = Number(headerValue);
  if (Number.isFinite(seconds) && seconds >= 0) {
    return seconds * 1000;
  }
  const dateMs = Date.parse(headerValue);
  if (!Number.isNaN(dateMs)) {
    return Math.max(0, dateMs - Date.now());
  }
  return null;
}

export function computeBackoffDelayMs(attempt: number, retryAfterMs: number | null): number {
  if (retryAfterMs !== null) {
    return Math.min(retryAfterMs + Math.floor(Math.random() * 250), 30_000);
  }
  const base = Math.min(300 * 2 ** attempt, 10_000);
  const jitter = Math.floor(Math.random() * 250);
  return base + jitter;
}

export class ApiClient {
  private csrfTokenCache: string | null = null;
  private refreshInFlight: Promise<boolean> | null = null;

  constructor(
    private readonly baseUrl = API_BASE,
    private readonly fetchFn: typeof fetch = fetch,
    private readonly hooks: ApiClientHooks = {},
  ) {}

  private async refreshSessionSingleFlight(): Promise<boolean> {
    if (this.refreshInFlight) {
      return this.refreshInFlight;
    }

    this.refreshInFlight = (async () => {
      try {
        const csrf = await this.ensureCsrfToken();
        const res = await this.fetchFn(`${this.baseUrl}/auth/refresh`, {
          method: 'POST',
          credentials: 'include',
          headers: csrf ? { 'x-csrf-token': csrf } : {},
        });
        if (!res.ok) {
          this.hooks.onSessionExpired?.();
          return false;
        }
        return true;
      } catch {
        this.hooks.onSessionExpired?.();
        return false;
      } finally {
        this.refreshInFlight = null;
      }
    })();

    return this.refreshInFlight;
  }

  async ensureCsrfToken(): Promise<string | null> {
    const fromCookie = readCookie('csrf_token');
    if (fromCookie) {
      this.csrfTokenCache = fromCookie;
      return fromCookie;
    }
    if (this.csrfTokenCache) return this.csrfTokenCache;

    try {
      const res = await this.fetchFn(`${this.baseUrl}/auth/csrf`, {
        method: 'GET',
        credentials: 'include',
      });
      if (res.ok) {
        const data = (await res.json()) as { csrfToken?: string };
        if (data.csrfToken) {
          this.csrfTokenCache = data.csrfToken;
          return data.csrfToken;
        }
      }
    } catch {
      // Ignore
    }
    return null;
  }

  async request<P extends keyof ApiPaths & string, M extends keyof ApiPaths[P] & HttpMethod>(
    path: P,
    method: M,
    options: {
      body?: ApiPaths[P][M] extends { request: infer R } ? R : never;
      headers?: Record<string, string>;
      signal?: AbortSignal;
      maxRetries?: number;
    } = {},
  ): Promise<ApiPaths[P][M] extends { response: infer Res } ? Res : unknown> {
    return this.rawRequest(path, method, options) as Promise<
      ApiPaths[P][M] extends { response: infer Res } ? Res : unknown
    >;
  }

  async rawRequest<T = unknown>(
    path: string,
    method: HttpMethod,
    options: {
      body?: unknown;
      headers?: Record<string, string>;
      signal?: AbortSignal;
      maxRetries?: number;
      _hasRefreshed?: boolean;
    } = {},
  ): Promise<T> {
    const maxRetries = options.maxRetries ?? 3;

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      const headers: Record<string, string> = {
        ...options.headers,
      };

      if (options.body !== undefined) {
        headers['Content-Type'] = 'application/json';
      }

      if (MUTATING_METHODS.has(method)) {
        const csrf = await this.ensureCsrfToken();
        if (csrf) {
          headers['x-csrf-token'] = csrf;
        }
      }

      const res = await this.fetchFn(`${this.baseUrl}${path}`, {
        method,
        credentials: 'include',
        headers,
        body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
        signal: options.signal,
      });

      const serverTimeHeader = res.headers.get('x-server-time');
      if (serverTimeHeader) {
        const ms = Number(serverTimeHeader);
        if (Number.isFinite(ms)) {
          this.hooks.onServerTime?.(ms);
        }
      }

      if (
        res.status === 401 &&
        !options._hasRefreshed &&
        !NO_REFRESH_PATHS.has(path)
      ) {
        const refreshed = await this.refreshSessionSingleFlight();
        if (refreshed) {
          return this.rawRequest<T>(path, method, { ...options, _hasRefreshed: true });
        }
      }

      if ((res.status === 429 || res.status === 503) && attempt < maxRetries) {
        const retryAfterMs = parseRetryAfterMs(res.headers.get('retry-after'));
        const delayMs = computeBackoffDelayMs(attempt, retryAfterMs);
        await new Promise((r) => setTimeout(r, delayMs));
        continue;
      }

      if (res.status === 204 || res.status === 304) {
        return undefined as T;
      }

      const text = await res.text();
      const parsed = text ? (JSON.parse(text) as Record<string, unknown>) : {};

      if (!res.ok) {
        const errObj = (parsed.error ?? {}) as {
          code?: string;
          message?: string;
          requestId?: string;
          details?: unknown;
        };
        throw new ApiClientError(
          res.status,
          errObj.code ?? `HTTP_${res.status}`,
          errObj.message ?? res.statusText ?? 'Request failed',
          errObj.requestId,
          errObj.details,
        );
      }

      return parsed as T;
    }

    throw new ApiClientError(503, 'RETRY_EXHAUSTED', 'Service temporarily unavailable');
  }

  async downloadBlob(path: string, filename: string): Promise<void> {
    let res = await this.fetchFn(`${this.baseUrl}${path}`, {
      method: 'GET',
      credentials: 'include',
    });
    if (res.status === 401) {
      const refreshed = await this.refreshSessionSingleFlight();
      if (refreshed) {
        res = await this.fetchFn(`${this.baseUrl}${path}`, {
          method: 'GET',
          credentials: 'include',
        });
      }
    }
    if (!res.ok) {
      throw new ApiClientError(res.status, `HTTP_${res.status}`, 'Download failed');
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }
}

export const apiClient = new ApiClient();
