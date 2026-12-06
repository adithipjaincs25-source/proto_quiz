import type { FastifyReply } from 'fastify';
import { SignJWT, jwtVerify } from 'jose';
import { AppError } from '@/lib/errors.js';
import type { UserRole } from '@/plugins/auth.js';

export const ACCESS_TOKEN_TTL_SECONDS = 10 * 60; // 10 minutes
export const REFRESH_TOKEN_TTL_SECONDS = 7 * 24 * 60 * 60; // 7 days
export const MFA_CHALLENGE_TTL_SECONDS = 5 * 60; // 5 minutes

export interface AccessTokenClaims {
  sub: string;
  role: UserRole;
  sid: string;
  family: string;
}

export interface MfaChallengeClaims {
  sub: string;
  role: UserRole;
  purpose: 'mfa_verify';
}

function secretKey(secret: string): Uint8Array {
  return new TextEncoder().encode(secret);
}

export async function signAccessToken(
  claims: AccessTokenClaims,
  jwtAccessSecret: string,
): Promise<string> {
  return new SignJWT({
    role: claims.role,
    sid: claims.sid,
    family: claims.family,
  })
    .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
    .setSubject(claims.sub)
    .setIssuedAt()
    .setExpirationTime(`${ACCESS_TOKEN_TTL_SECONDS}s`)
    .sign(secretKey(jwtAccessSecret));
}

export async function verifyAccessToken(
  token: string,
  jwtAccessSecret: string,
): Promise<AccessTokenClaims> {
  try {
    const { payload } = await jwtVerify(token, secretKey(jwtAccessSecret), {
      algorithms: ['HS256'],
    });

    if (
      typeof payload.sub !== 'string' ||
      typeof payload.role !== 'string' ||
      typeof payload.sid !== 'string' ||
      typeof payload.family !== 'string'
    ) {
      throw new AppError(401, 'INVALID_TOKEN', 'Invalid access token claims');
    }

    return {
      sub: payload.sub,
      role: payload.role as UserRole,
      sid: payload.sid,
      family: payload.family,
    };
  } catch (err) {
    if (err instanceof AppError) {
      throw err;
    }
    throw new AppError(401, 'INVALID_TOKEN', 'Invalid or expired access token');
  }
}

export async function signMfaChallengeToken(
  claims: { sub: string; role: UserRole },
  jwtAccessSecret: string,
): Promise<string> {
  return new SignJWT({
    role: claims.role,
    purpose: 'mfa_verify',
  })
    .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
    .setSubject(claims.sub)
    .setIssuedAt()
    .setExpirationTime(`${MFA_CHALLENGE_TTL_SECONDS}s`)
    .sign(secretKey(jwtAccessSecret));
}

export async function verifyMfaChallengeToken(
  token: string,
  jwtAccessSecret: string,
): Promise<MfaChallengeClaims> {
  try {
    const { payload } = await jwtVerify(token, secretKey(jwtAccessSecret), {
      algorithms: ['HS256'],
    });

    if (
      typeof payload.sub !== 'string' ||
      typeof payload.role !== 'string' ||
      payload.purpose !== 'mfa_verify'
    ) {
      throw new AppError(401, 'INVALID_MFA_TOKEN', 'Invalid MFA challenge token');
    }

    return {
      sub: payload.sub,
      role: payload.role as UserRole,
      purpose: 'mfa_verify',
    };
  } catch (err) {
    if (err instanceof AppError) {
      throw err;
    }
    throw new AppError(401, 'INVALID_MFA_TOKEN', 'Invalid or expired MFA challenge token');
  }
}

export function setAuthCookies(
  reply: FastifyReply,
  tokens: { accessToken: string; refreshToken: string },
): void {
  void reply.setCookie('access_token', tokens.accessToken, {
    httpOnly: true,
    secure: true,
    sameSite: 'strict',
    path: '/',
    maxAge: ACCESS_TOKEN_TTL_SECONDS,
  });

  void reply.setCookie('refresh_token', tokens.refreshToken, {
    httpOnly: true,
    secure: true,
    sameSite: 'strict',
    path: '/auth/refresh',
    maxAge: REFRESH_TOKEN_TTL_SECONDS,
  });
}

export function clearAuthCookies(reply: FastifyReply): void {
  void reply.clearCookie('access_token', {
    httpOnly: true,
    secure: true,
    sameSite: 'strict',
    path: '/',
  });
  void reply.clearCookie('refresh_token', {
    httpOnly: true,
    secure: true,
    sameSite: 'strict',
    path: '/auth/refresh',
  });
}
