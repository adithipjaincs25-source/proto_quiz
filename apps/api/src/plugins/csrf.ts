import type { FastifyInstance, FastifyRequest } from 'fastify';
import { randomTokenBase64Url, timingSafeEqualString } from '@/lib/crypto.js';
import { AppError } from '@/lib/errors.js';

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const CSRF_EXEMPT_PATHS = new Set([
  '/auth/login',
  '/auth/register',
  '/auth/refresh',
  '/auth/2fa/login',
]);

function extractOrigin(headerValue: string | undefined): string | null {
  if (!headerValue) return null;
  try {
    return new URL(headerValue).origin;
  } catch {
    return null;
  }
}

export async function registerCsrfProtection(
  app: FastifyInstance,
  allowedOrigins: string[],
): Promise<void> {
  const allowedSet = new Set(allowedOrigins);

  app.addHook('preValidation', async (request: FastifyRequest) => {
    if (!MUTATING_METHODS.has(request.method)) {
      return;
    }

    const originHeader =
      typeof request.headers.origin === 'string'
        ? request.headers.origin
        : extractOrigin(request.headers.referer);

    // If a browser Origin/Referer is present, it MUST match CORS_ORIGINS
    if (originHeader && !allowedSet.has(originHeader)) {
      throw new AppError(403, 'CSRF_ORIGIN_MISMATCH', 'Origin not allowed');
    }

    const urlPath = request.url.split('?')[0] ?? request.url;
    if (CSRF_EXEMPT_PATHS.has(urlPath)) {
      return;
    }

    // Enforce double-submit CSRF token whenever browser Origin or csrf_token cookie is present
    const csrfCookie = request.cookies?.csrf_token;
    if (originHeader || csrfCookie) {
      const csrfHeader = request.headers['x-csrf-token'];
      if (
        typeof csrfCookie !== 'string' ||
        typeof csrfHeader !== 'string' ||
        csrfCookie.length < 16 ||
        !timingSafeEqualString(csrfCookie, csrfHeader)
      ) {
        throw new AppError(403, 'CSRF_TOKEN_INVALID', 'Missing or invalid CSRF token');
      }
    }
  });
}

export function issueCsrfCookie(reply: {
  setCookie: (name: string, value: string, opts: Record<string, unknown>) => unknown;
}): string {
  const token = randomTokenBase64Url(24);
  void reply.setCookie('csrf_token', token, {
    httpOnly: false,
    secure: true,
    sameSite: 'strict',
    path: '/',
    maxAge: 7 * 24 * 60 * 60,
  });
  return token;
}
