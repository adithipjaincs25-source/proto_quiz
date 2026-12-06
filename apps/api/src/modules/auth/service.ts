import { randomUUID } from 'node:crypto';
import { generateSecret, generateURI, verifySync } from 'otplib';
import QRCode from 'qrcode';
import type { Env } from '@/config/env.js';
import {
  decryptField,
  encryptField,
  generateTempPassword,
  getDummyPasswordHash,
  hashPassword,
  randomTokenBase64Url,
  sha256Hex,
  timingSafeEqualString,
  verifyPassword,
  verifyTurnstileToken,
} from '@/lib/crypto.js';
import { AppError } from '@/lib/errors.js';
import { validatePasswordPolicy } from '@/lib/passwords.js';
import { activeSessionRedisKey } from '@/plugins/auth.js';
import type { RedisLike } from '@/plugins/redis.js';
import { AuthRepo, type UserRecord } from './repo.js';
import type { WhitelistedUser } from './schema.js';
import {
  REFRESH_TOKEN_TTL_SECONDS,
  signAccessToken,
  signMfaChallengeToken,
  verifyMfaChallengeToken,
} from './tokens.js';

const LOGIN_FAIL_WINDOW_SECONDS = 15 * 60;

export function toWhitelistedUser(user: UserRecord): WhitelistedUser {
  return {
    id: user.id,
    email: user.email,
    displayName: user.displayName,
    rollNo: user.rollNo,
    role: user.role,
    totpEnabled: user.totpEnabled,
    mustChangePassword: user.mustChangePassword,
    isActive: user.isActive,
    disqualified: user.disqualified,
    createdAt: user.createdAt.toISOString(),
  };
}

export class AuthService {
  constructor(
    private readonly repo: AuthRepo,
    private readonly redis: RedisLike,
    private readonly env: Env,
  ) {}

  private async setActiveSessionInRedis(userId: string, sid: string): Promise<void> {
    try {
      await this.redis.set(
        activeSessionRedisKey(userId),
        sid,
        'EX',
        REFRESH_TOKEN_TTL_SECONDS,
      );
    } catch {
      // Non-fatal: auth middleware falls back to DB when Redis is unavailable
    }
  }

  private async clearActiveSessionInRedis(userId: string): Promise<void> {
    try {
      await this.redis.del(activeSessionRedisKey(userId));
    } catch {
      // Non-fatal
    }
  }

  private async recordLoginFailureHook(email: string, ip: string): Promise<void> {
    try {
      const ipKey = `auth:fail:ip:${ip}`;
      const emailKey = `auth:fail:email:${email.toLowerCase()}`;
      const [ipCount, emailCount] = await Promise.all([
        this.redis.incr(ipKey),
        this.redis.incr(emailKey),
      ]);
      if (ipCount === 1) await this.redis.expire(ipKey, LOGIN_FAIL_WINDOW_SECONDS);
      if (emailCount === 1) await this.redis.expire(emailKey, LOGIN_FAIL_WINDOW_SECONDS);
    } catch {
      // Non-fatal
    }
  }

  private async checkLockoutHook(email: string, ip: string): Promise<void> {
    try {
      const [ipFails, emailFails] = await Promise.all([
        this.redis.get(`auth:fail:ip:${ip}`),
        this.redis.get(`auth:fail:email:${email.toLowerCase()}`),
      ]);
      if (Number(ipFails ?? 0) >= 50 || Number(emailFails ?? 0) >= 15) {
        throw new AppError(
          429,
          'ACCOUNT_LOCKED',
          'Too many failed login attempts. Please wait and try again.',
        );
      }
    } catch (err) {
      if (err instanceof AppError) throw err;
    }
  }

  private async clearLoginFailureHooks(email: string, ip: string): Promise<void> {
    try {
      await this.redis.del(`auth:fail:ip:${ip}`, `auth:fail:email:${email.toLowerCase()}`);
    } catch {
      // Non-fatal
    }
  }

  private async verifyTurnstileIfConfigured(token: string | undefined, ip: string): Promise<void> {
    if (!this.env.TURNSTILE_SECRET_KEY) {
      return;
    }
    const ok = await verifyTurnstileToken(token, this.env.TURNSTILE_SECRET_KEY, ip);
    if (!ok) {
      throw new AppError(400, 'BOT_CHECK_FAILED', 'Bot verification failed');
    }
  }

  private async issueSessionForUser(
    user: UserRecord,
    ip: string,
    userAgent: string,
  ): Promise<{ accessToken: string; refreshToken: string }> {
    const familyId = randomUUID();
    const refreshToken = randomTokenBase64Url(32);
    const refreshHash = sha256Hex(refreshToken);
    const expiresAt = new Date(Date.now() + REFRESH_TOKEN_TTL_SECONDS * 1000);

    const session = await this.repo.createSingleActiveSession({
      userId: user.id,
      familyId,
      refreshHash,
      ip,
      userAgent,
      expiresAt,
    });

    await this.setActiveSessionInRedis(user.id, session.id);

    const accessToken = await signAccessToken(
      {
        sub: user.id,
        role: user.role,
        sid: session.id,
        family: familyId,
      },
      this.env.JWT_ACCESS_SECRET,
    );

    return { accessToken, refreshToken };
  }

  async register(input: {
    email: string;
    rollNo: string;
    displayName: string;
    password: string;
    registrationCode: string;
    turnstileToken?: string | undefined;
    ip: string;
  }): Promise<WhitelistedUser> {
    await this.verifyTurnstileIfConfigured(input.turnstileToken, input.ip);

    if (!timingSafeEqualString(input.registrationCode, this.env.EVENT_REGISTRATION_CODE)) {
      throw new AppError(403, 'INVALID_REGISTRATION_CODE', 'Invalid event registration code');
    }

    const policy = validatePasswordPolicy(input.password);
    if (!policy.ok) {
      throw new AppError(400, 'WEAK_PASSWORD', policy.reason);
    }

    const existing = await this.repo.findUserByEmail(input.email);
    if (existing) {
      throw new AppError(409, 'EMAIL_EXISTS', 'An account with this email already exists');
    }

    const passwordHash = await hashPassword(input.password);
    const user = await this.repo.createUser({
      email: input.email,
      rollNo: input.rollNo,
      displayName: input.displayName,
      passwordHash,
    });

    return toWhitelistedUser(user);
  }

  async login(input: {
    email: string;
    password: string;
    turnstileToken?: string | undefined;
    ip: string;
    userAgent: string;
  }): Promise<
    | { requires2fa: true; mfaToken: string }
    | { requires2fa: false; user: WhitelistedUser; accessToken: string; refreshToken: string }
  > {
    await this.verifyTurnstileIfConfigured(input.turnstileToken, input.ip);
    await this.checkLockoutHook(input.email, input.ip);

    const user = await this.repo.findUserByEmail(input.email);
    const hashToCheck = user ? user.passwordHash : await getDummyPasswordHash();
    const passwordMatches = await verifyPassword(hashToCheck, input.password);

    if (!user || !passwordMatches) {
      await this.recordLoginFailureHook(input.email, input.ip);
      throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password');
    }

    if (!user.isActive || user.disqualified) {
      throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password');
    }

    if (user.role === 'participant' && (await this.repo.isUserTeamDisqualified(user.id))) {
      throw new AppError(403, 'TEAM_DISQUALIFIED', 'Your team has been disqualified');
    }

    await this.clearLoginFailureHooks(input.email, input.ip);

    if (user.totpEnabled) {
      const mfaToken = await signMfaChallengeToken(
        { sub: user.id, role: user.role },
        this.env.JWT_ACCESS_SECRET,
      );
      return { requires2fa: true, mfaToken };
    }

    const tokens = await this.issueSessionForUser(user, input.ip, input.userAgent);
    return {
      requires2fa: false,
      user: toWhitelistedUser(user),
      ...tokens,
    };
  }

  async completeMfaLogin(input: {
    mfaToken: string;
    code?: string | undefined;
    recoveryCode?: string | undefined;
    ip: string;
    userAgent: string;
  }): Promise<{ user: WhitelistedUser; accessToken: string; refreshToken: string }> {
    const claims = await verifyMfaChallengeToken(input.mfaToken, this.env.JWT_ACCESS_SECRET);
    const user = await this.repo.findUserById(claims.sub);

    if (!user || !user.isActive || !user.totpEnabled || !user.totpSecretEnc) {
      throw new AppError(401, 'INVALID_MFA_TOKEN', 'Invalid MFA session');
    }

    if (input.code) {
      const secret = decryptField(user.totpSecretEnc, this.env.FIELD_ENCRYPTION_KEY);
      const result = verifySync({ token: input.code, secret });
      if (!result.valid) {
        throw new AppError(401, 'INVALID_TOTP_CODE', 'Invalid verification code');
      }
    } else if (input.recoveryCode) {
      const codeHash = sha256Hex(input.recoveryCode.trim().toUpperCase());
      const consumed = await this.repo.consumeRecoveryCode(user.id, codeHash);
      if (!consumed) {
        throw new AppError(401, 'INVALID_RECOVERY_CODE', 'Invalid or already used recovery code');
      }
    } else {
      throw new AppError(400, 'VALIDATION_ERROR', 'TOTP or recovery code required');
    }

    const tokens = await this.issueSessionForUser(user, input.ip, input.userAgent);
    return {
      user: toWhitelistedUser(user),
      ...tokens,
    };
  }

  async refresh(input: {
    refreshToken: string | undefined;
    ip: string;
    userAgent: string;
  }): Promise<{ accessToken: string; refreshToken: string }> {
    if (!input.refreshToken) {
      throw new AppError(401, 'UNAUTHORIZED', 'Refresh token missing');
    }

    const tokenHash = sha256Hex(input.refreshToken);
    const existing = await this.repo.findSessionByRefreshHash(tokenHash);
    if (!existing) {
      throw new AppError(401, 'INVALID_REFRESH_TOKEN', 'Invalid refresh token');
    }

    // Reuse detection: token was already replaced or revoked -> revoke entire family!
    if (existing.revokedAt !== null || existing.replacedBy !== null) {
      await this.repo.revokeSessionFamily(existing.familyId);
      await this.clearActiveSessionInRedis(existing.userId);
      await this.repo.logSecurityFlag({
        userId: existing.userId,
        kind: 'refresh_token_reuse',
        severity: 'high',
        meta: {
          familyId: existing.familyId,
          sessionId: existing.id,
          ip: input.ip,
        },
      });
      throw new AppError(
        401,
        'TOKEN_REUSE_DETECTED',
        'Refresh token reuse detected; session family revoked',
      );
    }

    if (existing.expiresAt.getTime() <= Date.now()) {
      throw new AppError(401, 'REFRESH_EXPIRED', 'Refresh token expired');
    }

    const user = await this.repo.findUserById(existing.userId);
    if (!user || !user.isActive || user.disqualified) {
      await this.repo.revokeSessionFamily(existing.familyId);
      await this.clearActiveSessionInRedis(existing.userId);
      throw new AppError(401, 'ACCOUNT_INACTIVE', 'Account is inactive');
    }

    const newRefreshToken = randomTokenBase64Url(32);
    const newRefreshHash = sha256Hex(newRefreshToken);
    const expiresAt = new Date(Date.now() + REFRESH_TOKEN_TTL_SECONDS * 1000);

    let newSession;
    try {
      newSession = await this.repo.rotateSession({
        oldSessionId: existing.id,
        userId: existing.userId,
        familyId: existing.familyId,
        newRefreshHash,
        ip: input.ip,
        userAgent: input.userAgent,
        expiresAt,
      });
    } catch {
      await this.repo.revokeSessionFamily(existing.familyId);
      await this.clearActiveSessionInRedis(existing.userId);
      await this.repo.logSecurityFlag({
        userId: existing.userId,
        kind: 'refresh_token_race',
        severity: 'high',
        meta: { familyId: existing.familyId, sessionId: existing.id, ip: input.ip },
      });
      throw new AppError(
        401,
        'TOKEN_REUSE_DETECTED',
        'Concurrent refresh detected; session family revoked',
      );
    }

    await this.setActiveSessionInRedis(user.id, newSession!.id);

    const accessToken = await signAccessToken(
      {
        sub: user.id,
        role: user.role,
        sid: newSession!.id,
        family: existing.familyId,
      },
      this.env.JWT_ACCESS_SECRET,
    );

    return { accessToken, refreshToken: newRefreshToken };
  }

  async logout(userId: string, sid: string): Promise<void> {
    await this.repo.revokeSessionById(sid, userId);
    await this.clearActiveSessionInRedis(userId);
  }

  async logoutAll(userId: string): Promise<void> {
    await this.repo.revokeAllUserSessions(userId);
    await this.clearActiveSessionInRedis(userId);
  }

  async changePassword(input: {
    userId: string;
    currentPassword: string;
    newPassword: string;
  }): Promise<void> {
    const user = await this.repo.findUserById(input.userId);
    if (!user) {
      throw new AppError(404, 'USER_NOT_FOUND', 'User not found');
    }

    const ok = await verifyPassword(user.passwordHash, input.currentPassword);
    if (!ok) {
      throw new AppError(401, 'INVALID_CREDENTIALS', 'Current password is incorrect');
    }

    const policy = validatePasswordPolicy(input.newPassword);
    if (!policy.ok) {
      throw new AppError(400, 'WEAK_PASSWORD', policy.reason);
    }

    const newHash = await hashPassword(input.newPassword);
    await this.repo.updateUserPassword({
      userId: user.id,
      passwordHash: newHash,
      mustChangePassword: false,
    });
    await this.repo.revokeAllUserSessions(user.id);
    await this.clearActiveSessionInRedis(user.id);
  }

  async enrollTotp(userId: string): Promise<{ otpauthUri: string; qrDataUrl: string }> {
    const user = await this.repo.findUserById(userId);
    if (!user) {
      throw new AppError(404, 'USER_NOT_FOUND', 'User not found');
    }

    const secret = generateSecret();
    const otpauthUri = generateURI({
      issuer: 'NexaCorp Mission',
      label: user.email,
      secret,
    });
    const encrypted = encryptField(secret, this.env.FIELD_ENCRYPTION_KEY);
    await this.repo.setPendingTotpSecret(user.id, encrypted);
    const qrDataUrl = await QRCode.toDataURL(otpauthUri);

    return { otpauthUri, qrDataUrl };
  }

  async verifyTotpEnrollment(
    userId: string,
    code: string,
  ): Promise<{ totpEnabled: true; recoveryCodes: string[] }> {
    const user = await this.repo.findUserById(userId);
    if (!user || !user.totpSecretEnc) {
      throw new AppError(400, 'TOTP_NOT_ENROLLED', 'Start TOTP enrollment first');
    }

    const secret = decryptField(user.totpSecretEnc, this.env.FIELD_ENCRYPTION_KEY);
    const result = verifySync({ token: code, secret });
    if (!result.valid) {
      throw new AppError(400, 'INVALID_TOTP_CODE', 'Invalid verification code');
    }

    const recoveryCodes = Array.from({ length: 10 }, () =>
      randomTokenBase64Url(6).toUpperCase(),
    );
    const codeHashes = recoveryCodes.map((c) => sha256Hex(c));

    await this.repo.enableTotpWithRecoveryCodes(user.id, codeHashes);
    return { totpEnabled: true, recoveryCodes };
  }

  async getMe(userId: string): Promise<WhitelistedUser> {
    const user = await this.repo.findUserById(userId);
    if (!user) {
      throw new AppError(404, 'USER_NOT_FOUND', 'User not found');
    }
    return toWhitelistedUser(user);
  }

  async adminRevokeSessions(input: {
    actorId: string;
    actorRole: string;
    targetUserId: string;
    ip: string;
  }): Promise<void> {
    const target = await this.repo.findUserById(input.targetUserId);
    if (!target) {
      throw new AppError(404, 'USER_NOT_FOUND', 'Target user not found');
    }

    await this.repo.revokeAllUserSessions(target.id);
    await this.clearActiveSessionInRedis(target.id);
    await this.repo.appendAuditLog({
      actorId: input.actorId,
      actorRole: input.actorRole,
      action: 'admin.revoke_sessions',
      targetType: 'user',
      targetId: target.id,
      meta: {},
      ip: input.ip,
    });
  }

  async adminResetPassword(input: {
    actorId: string;
    actorRole: string;
    targetUserId: string;
    ip: string;
  }): Promise<{ userId: string; tempPassword: string; mustChangePassword: true }> {
    const target = await this.repo.findUserById(input.targetUserId);
    if (!target) {
      throw new AppError(404, 'USER_NOT_FOUND', 'Target user not found');
    }

    const tempPassword = generateTempPassword(12);
    const passwordHash = await hashPassword(tempPassword);

    await this.repo.updateUserPassword({
      userId: target.id,
      passwordHash,
      mustChangePassword: true,
    });
    await this.repo.revokeAllUserSessions(target.id);
    await this.clearActiveSessionInRedis(target.id);
    await this.repo.appendAuditLog({
      actorId: input.actorId,
      actorRole: input.actorRole,
      action: 'admin.reset_password',
      targetType: 'user',
      targetId: target.id,
      meta: {},
      ip: input.ip,
    });

    return {
      userId: target.id,
      tempPassword,
      mustChangePassword: true,
    };
  }
}
