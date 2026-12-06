import { and, eq, isNull, sql } from 'drizzle-orm';
import type { DbClient } from '@/db/index.js';
import {
  auditLog,
  securityFlags,
  sessions,
  teamMembers,
  teams,
  totpRecoveryCodes,
  users,
} from '@/db/schema/index.js';
import type { UserRole } from '@/plugins/auth.js';

export interface UserRecord {
  id: string;
  email: string;
  displayName: string;
  rollNo: string | null;
  passwordHash: string;
  role: UserRole;
  totpSecretEnc: string | null;
  totpEnabled: boolean;
  mustChangePassword: boolean;
  isActive: boolean;
  disqualified: boolean;
  createdAt: Date;
}

export interface SessionRecord {
  id: string;
  userId: string;
  familyId: string;
  refreshHash: string;
  expiresAt: Date;
  revokedAt: Date | null;
  replacedBy: string | null;
}

export class AuthRepo {
  constructor(private readonly db: DbClient) {}

  async findUserByEmail(email: string): Promise<UserRecord | null> {
    const [row] = await this.db
      .select()
      .from(users)
      .where(eq(users.email, email))
      .limit(1);
    return row ?? null;
  }

  async findUserById(id: string): Promise<UserRecord | null> {
    const [row] = await this.db
      .select()
      .from(users)
      .where(eq(users.id, id))
      .limit(1);
    return row ?? null;
  }

  async isUserTeamDisqualified(userId: string): Promise<boolean> {
    const [row] = await this.db
      .select({ status: teams.status })
      .from(teamMembers)
      .innerJoin(teams, eq(teams.id, teamMembers.teamId))
      .where(eq(teamMembers.userId, userId))
      .limit(1);
    return row?.status === 'disqualified';
  }

  async createUser(input: {
    email: string;
    rollNo: string;
    displayName: string;
    passwordHash: string;
  }): Promise<UserRecord> {
    const [created] = await this.db
      .insert(users)
      .values({
        email: input.email,
        rollNo: input.rollNo,
        displayName: input.displayName,
        passwordHash: input.passwordHash,
        role: 'participant',
        mustChangePassword: false,
        isActive: true,
      })
      .returning();
    return created!;
  }

  async createSingleActiveSession(input: {
    userId: string;
    familyId: string;
    refreshHash: string;
    ip: string;
    userAgent: string;
    expiresAt: Date;
  }): Promise<SessionRecord> {
    return this.db.transaction(async (tx) => {
      await tx
        .update(sessions)
        .set({ revokedAt: new Date() })
        .where(and(eq(sessions.userId, input.userId), isNull(sessions.revokedAt)));

      const [created] = await tx
        .insert(sessions)
        .values({
          userId: input.userId,
          familyId: input.familyId,
          refreshHash: input.refreshHash,
          ip: input.ip,
          userAgent: input.userAgent,
          expiresAt: input.expiresAt,
        })
        .returning();

      return created!;
    });
  }

  async findSessionByRefreshHash(refreshHash: string): Promise<SessionRecord | null> {
    const [row] = await this.db
      .select()
      .from(sessions)
      .where(eq(sessions.refreshHash, refreshHash))
      .limit(1);
    return row ?? null;
  }

  async rotateSession(input: {
    oldSessionId: string;
    userId: string;
    familyId: string;
    newRefreshHash: string;
    ip: string;
    userAgent: string;
    expiresAt: Date;
  }): Promise<SessionRecord | null> {
    return this.db.transaction(async (tx) => {
      const [newSession] = await tx
        .insert(sessions)
        .values({
          userId: input.userId,
          familyId: input.familyId,
          refreshHash: input.newRefreshHash,
          ip: input.ip,
          userAgent: input.userAgent,
          expiresAt: input.expiresAt,
        })
        .returning();

      const updated = await tx
        .update(sessions)
        .set({
          revokedAt: new Date(),
          replacedBy: newSession!.id,
        })
        .where(
          and(
            eq(sessions.id, input.oldSessionId),
            isNull(sessions.revokedAt),
            isNull(sessions.replacedBy),
          ),
        )
        .returning({ id: sessions.id });

      if (updated.length === 0) {
        // Concurrent refresh race detected; roll back new session
        throw new Error('CONCURRENT_REFRESH_RACE');
      }

      return newSession!;
    });
  }

  async revokeSessionFamily(familyId: string): Promise<void> {
    await this.db
      .update(sessions)
      .set({ revokedAt: new Date() })
      .where(and(eq(sessions.familyId, familyId), isNull(sessions.revokedAt)));
  }

  async revokeSessionById(sessionId: string, userId: string): Promise<void> {
    await this.db
      .update(sessions)
      .set({ revokedAt: new Date() })
      .where(and(eq(sessions.id, sessionId), eq(sessions.userId, userId), isNull(sessions.revokedAt)));
  }

  async revokeAllUserSessions(userId: string): Promise<void> {
    await this.db
      .update(sessions)
      .set({ revokedAt: new Date() })
      .where(and(eq(sessions.userId, userId), isNull(sessions.revokedAt)));
  }

  async updateUserPassword(input: {
    userId: string;
    passwordHash: string;
    mustChangePassword: boolean;
  }): Promise<void> {
    await this.db
      .update(users)
      .set({
        passwordHash: input.passwordHash,
        mustChangePassword: input.mustChangePassword,
      })
      .where(eq(users.id, input.userId));
  }

  async setPendingTotpSecret(userId: string, totpSecretEnc: string): Promise<void> {
    await this.db
      .update(users)
      .set({
        totpSecretEnc,
        totpEnabled: false,
      })
      .where(eq(users.id, userId));
  }

  async enableTotpWithRecoveryCodes(userId: string, codeHashes: string[]): Promise<void> {
    await this.db.transaction(async (tx) => {
      await tx
        .update(users)
        .set({ totpEnabled: true })
        .where(eq(users.id, userId));

      await tx.delete(totpRecoveryCodes).where(eq(totpRecoveryCodes.userId, userId));

      await tx.insert(totpRecoveryCodes).values(
        codeHashes.map((codeHash) => ({
          userId,
          codeHash,
        })),
      );
    });
  }

  async consumeRecoveryCode(userId: string, codeHash: string): Promise<boolean> {
    const consumed = await this.db
      .update(totpRecoveryCodes)
      .set({ usedAt: new Date() })
      .where(
        and(
          eq(totpRecoveryCodes.userId, userId),
          eq(totpRecoveryCodes.codeHash, codeHash),
          isNull(totpRecoveryCodes.usedAt),
        ),
      )
      .returning({ id: totpRecoveryCodes.id });

    return consumed.length > 0;
  }

  async logSecurityFlag(input: {
    userId: string;
    kind: string;
    severity: 'low' | 'medium' | 'high' | 'critical';
    meta: Record<string, unknown>;
  }): Promise<void> {
    await this.db.insert(securityFlags).values({
      userId: input.userId,
      kind: input.kind,
      severity: input.severity,
      meta: input.meta,
    });
  }

  async appendAuditLog(input: {
    actorId: string | null;
    actorRole: string;
    action: string;
    targetType: string;
    targetId: string | null;
    meta: Record<string, unknown>;
    ip: string | null;
  }): Promise<void> {
    await this.db.transaction(async (tx) => {
      const [last] = await tx
        .select({ hash: auditLog.hash })
        .from(auditLog)
        .orderBy(sql`${auditLog.id} DESC`)
        .limit(1);

      const prevHash = last?.hash ?? 'GENESIS';
      const payload = JSON.stringify({
        actorId: input.actorId,
        actorRole: input.actorRole,
        action: input.action,
        targetType: input.targetType,
        targetId: input.targetId,
        meta: input.meta,
        prevHash,
      });
      const { createHash } = await import('node:crypto');
      const hash = createHash('sha256').update(payload).digest('hex');

      await tx.insert(auditLog).values({
        actorId: input.actorId,
        actorRole: input.actorRole,
        action: input.action,
        targetType: input.targetType,
        targetId: input.targetId,
        meta: input.meta,
        ip: input.ip,
        prevHash,
        hash,
      });
    });
  }
}
