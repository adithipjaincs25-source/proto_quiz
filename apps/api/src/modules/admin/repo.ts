import { and, count, eq, ilike, inArray, or, sql } from 'drizzle-orm';
import type { DbClient } from '@/db/index.js';
import { auditLog, sessions, teamMembers, teams, users } from '@/db/schema/index.js';
import type { UserRecord } from '@/modules/auth/repo.js';
import type { AgentRole, UserRole } from '@/plugins/auth.js';

export class AdminRepo {
  constructor(private readonly db: DbClient) {}

  async listUsers(filter: {
    q?: string | undefined;
    role?: UserRole | undefined;
    isActive?: boolean | undefined;
    disqualified?: boolean | undefined;
    page: number;
    limit: number;
  }): Promise<{ rows: UserRecord[]; total: number }> {
    const conditions = [];
    if (filter.q) {
      const pattern = `%${filter.q}%`;
      conditions.push(
        or(
          ilike(users.email, pattern),
          ilike(users.displayName, pattern),
          ilike(users.rollNo, pattern),
        ),
      );
    }
    if (filter.role !== undefined) conditions.push(eq(users.role, filter.role));
    if (filter.isActive !== undefined) conditions.push(eq(users.isActive, filter.isActive));
    if (filter.disqualified !== undefined) {
      conditions.push(eq(users.disqualified, filter.disqualified));
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
    const offset = (filter.page - 1) * filter.limit;

    const [rows, totalRows] = await Promise.all([
      this.db
        .select()
        .from(users)
        .where(whereClause)
        .orderBy(users.createdAt)
        .limit(filter.limit)
        .offset(offset),
      this.db.select({ value: count() }).from(users).where(whereClause),
    ]);

    return { rows, total: Number(totalRows[0]?.value ?? 0) };
  }

  async updateUser(
    userId: string,
    patch: {
      displayName?: string | undefined;
      rollNo?: string | null | undefined;
      role?: UserRole | undefined;
      isActive?: boolean | undefined;
      disqualified?: boolean | undefined;
    },
  ): Promise<UserRecord | null> {
    const [updated] = await this.db
      .update(users)
      .set(patch)
      .where(eq(users.id, userId))
      .returning();
    return updated ?? null;
  }

  async softDeleteUser(userId: string): Promise<boolean> {
    return this.db.transaction(async (tx) => {
      const [updated] = await tx
        .update(users)
        .set({ isActive: false })
        .where(eq(users.id, userId))
        .returning({ id: users.id });
      if (!updated) return false;

      await tx.update(sessions).set({ revokedAt: new Date() }).where(eq(sessions.userId, userId));
      return true;
    });
  }

  async findExistingEmails(emails: string[]): Promise<Set<string>> {
    if (emails.length === 0) return new Set();
    const rows = await this.db
      .select({ email: users.email })
      .from(users)
      .where(inArray(users.email, emails));
    return new Set(rows.map((r) => r.email.toLowerCase()));
  }

  async bulkCreateUsers(
    records: Array<{
      email: string;
      displayName: string;
      rollNo: string;
      role: UserRole;
      passwordHash: string;
    }>,
  ): Promise<number> {
    return this.db.transaction(async (tx) => {
      await tx.insert(users).values(
        records.map((r) => ({
          email: r.email,
          displayName: r.displayName,
          rollNo: r.rollNo,
          role: r.role,
          passwordHash: r.passwordHash,
          mustChangePassword: true,
          isActive: true,
        })),
      );
      return records.length;
    });
  }

  async findUsersAndMembershipsByEmails(emails: string[]): Promise<
    Map<string, { userId: string; inTeam: boolean }>
  > {
    if (emails.length === 0) return new Map();
    const rows = await this.db
      .select({
        id: users.id,
        email: users.email,
        teamId: teamMembers.teamId,
      })
      .from(users)
      .leftJoin(teamMembers, eq(teamMembers.userId, users.id))
      .where(inArray(users.email, emails));

    const map = new Map<string, { userId: string; inTeam: boolean }>();
    for (const r of rows) {
      map.set(r.email.toLowerCase(), { userId: r.id, inTeam: r.teamId !== null });
    }
    return map;
  }

  async findExistingTeamNames(names: string[]): Promise<Set<string>> {
    if (names.length === 0) return new Set();
    const rows = await this.db
      .select({ name: teams.name })
      .from(teams)
      .where(inArray(teams.name, names));
    return new Set(rows.map((r) => r.name.toLowerCase()));
  }

  async bulkCreateTeams(
    items: Array<{
      name: string;
      inviteCode: string;
      agent1UserId: string;
      agent2UserId?: string | undefined;
    }>,
  ): Promise<number> {
    return this.db.transaction(async (tx) => {
      for (const item of items) {
        const [team] = await tx
          .insert(teams)
          .values({
            name: item.name,
            inviteCode: item.inviteCode,
            status: 'forming',
          })
          .returning({ id: teams.id });

        await tx.insert(teamMembers).values({
          teamId: team!.id,
          userId: item.agent1UserId,
          agentRole: 'agent1',
        });

        if (item.agent2UserId) {
          await tx.insert(teamMembers).values({
            teamId: team!.id,
            userId: item.agent2UserId,
            agentRole: 'agent2',
          });
        }
      }
      return items.length;
    });
  }

  async listTeams(filter: {
    q?: string | undefined;
    status?: 'forming' | 'ready' | 'playing' | 'finished' | 'disqualified' | undefined;
    page: number;
    limit: number;
  }) {
    const conditions = [];
    if (filter.q) conditions.push(ilike(teams.name, `%${filter.q}%`));
    if (filter.status) conditions.push(eq(teams.status, filter.status));
    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
    const offset = (filter.page - 1) * filter.limit;

    const [teamRows, totalRows] = await Promise.all([
      this.db
        .select()
        .from(teams)
        .where(whereClause)
        .orderBy(teams.createdAt)
        .limit(filter.limit)
        .offset(offset),
      this.db.select({ value: count() }).from(teams).where(whereClause),
    ]);

    const teamIds = teamRows.map((t) => t.id);
    const memberRows =
      teamIds.length > 0
        ? await this.db
            .select({
              teamId: teamMembers.teamId,
              userId: teamMembers.userId,
              agentRole: teamMembers.agentRole,
              email: users.email,
              displayName: users.displayName,
              rollNo: users.rollNo,
            })
            .from(teamMembers)
            .innerJoin(users, eq(users.id, teamMembers.userId))
            .where(inArray(teamMembers.teamId, teamIds))
        : [];

    return {
      teams: teamRows,
      members: memberRows,
      total: Number(totalRows[0]?.value ?? 0),
    };
  }

  async getTeamById(teamId: string) {
    const [team] = await this.db.select().from(teams).where(eq(teams.id, teamId)).limit(1);
    if (!team) return null;
    const members = await this.db
      .select({
        teamId: teamMembers.teamId,
        userId: teamMembers.userId,
        agentRole: teamMembers.agentRole,
        email: users.email,
        displayName: users.displayName,
        rollNo: users.rollNo,
      })
      .from(teamMembers)
      .innerJoin(users, eq(users.id, teamMembers.userId))
      .where(eq(teamMembers.teamId, teamId));
    return { team, members };
  }

  async mergeTeams(sourceId: string, targetId: string): Promise<void> {
    await this.db.transaction(async (tx) => {
      const [src] = await tx.select().from(teams).where(eq(teams.id, sourceId)).limit(1);
      const [dst] = await tx.select().from(teams).where(eq(teams.id, targetId)).limit(1);
      if (!src || !dst) throw new Error('TEAM_NOT_FOUND');
      if (src.status === 'playing' || dst.status === 'playing') {
        throw new Error('TEAM_LIVE');
      }

      const srcMembers = await tx.select().from(teamMembers).where(eq(teamMembers.teamId, sourceId));
      const dstMembers = await tx.select().from(teamMembers).where(eq(teamMembers.teamId, targetId));

      if (srcMembers.length + dstMembers.length > 2) {
        throw new Error('MERGE_EXCEEDS_CAP');
      }

      let hasAgent1 = dstMembers.some((m) => m.agentRole === 'agent1');
      await tx.delete(teamMembers).where(eq(teamMembers.teamId, sourceId));
      for (const m of srcMembers) {
        const nextRole: AgentRole = hasAgent1 ? 'agent2' : 'agent1';
        hasAgent1 = true;
        await tx.insert(teamMembers).values({
          teamId: targetId,
          userId: m.userId,
          agentRole: nextRole,
        });
      }

      await tx.delete(teams).where(eq(teams.id, sourceId));
      await tx
        .update(teams)
        .set({ status: 'forming', readyA: false, readyB: false, version: sql`${teams.version} + 1` })
        .where(eq(teams.id, targetId));
    });
  }

  async moveMember(input: {
    sourceTeamId: string;
    userId: string;
    targetTeamId: string;
    agentRole?: AgentRole | undefined;
  }): Promise<void> {
    await this.db.transaction(async (tx) => {
      const [src] = await tx.select().from(teams).where(eq(teams.id, input.sourceTeamId)).limit(1);
      const [dst] = await tx.select().from(teams).where(eq(teams.id, input.targetTeamId)).limit(1);
      if (!src || !dst) throw new Error('TEAM_NOT_FOUND');
      if (src.status === 'playing' || dst.status === 'playing') throw new Error('TEAM_LIVE');

      const dstMembers = await tx
        .select()
        .from(teamMembers)
        .where(eq(teamMembers.teamId, input.targetTeamId));
      if (dstMembers.length >= 2) throw new Error('TARGET_FULL');

      const [removed] = await tx
        .delete(teamMembers)
        .where(and(eq(teamMembers.teamId, input.sourceTeamId), eq(teamMembers.userId, input.userId)))
        .returning();
      if (!removed) throw new Error('MEMBER_NOT_FOUND');

      const takenRole = dstMembers[0]?.agentRole;
      const assignedRole: AgentRole =
        input.agentRole && input.agentRole !== takenRole
          ? input.agentRole
          : takenRole === 'agent1'
            ? 'agent2'
            : 'agent1';

      await tx.insert(teamMembers).values({
        teamId: input.targetTeamId,
        userId: input.userId,
        agentRole: assignedRole,
      });

      await tx
        .update(teams)
        .set({ status: 'forming', readyA: false, readyB: false, version: sql`${teams.version} + 1` })
        .where(inArray(teams.id, [input.sourceTeamId, input.targetTeamId]));
    });
  }

  async disbandTeam(teamId: string): Promise<void> {
    await this.db.transaction(async (tx) => {
      const [team] = await tx.select().from(teams).where(eq(teams.id, teamId)).limit(1);
      if (!team) throw new Error('TEAM_NOT_FOUND');
      if (team.status === 'playing') throw new Error('TEAM_LIVE');
      await tx.delete(teams).where(eq(teams.id, teamId));
    });
  }

  async forceReadyTeam(teamId: string): Promise<void> {
    await this.db.transaction(async (tx) => {
      const [team] = await tx.select().from(teams).where(eq(teams.id, teamId)).limit(1);
      if (!team) throw new Error('TEAM_NOT_FOUND');
      if (team.status === 'playing' || team.status === 'finished' || team.status === 'disqualified') {
        throw new Error('INVALID_STATE');
      }
      const members = await tx.select().from(teamMembers).where(eq(teamMembers.teamId, teamId));
      if (members.length < 2) throw new Error('NEED_TWO_MEMBERS');

      await tx
        .update(teams)
        .set({ readyA: true, readyB: true, status: 'ready', version: sql`${teams.version} + 1` })
        .where(eq(teams.id, teamId));
    });
  }

  async appendAuditLog(input: {
    actorId: string;
    actorRole: string;
    action: string;
    targetType: string;
    targetId: string | null;
    meta: Record<string, unknown>;
    ip: string;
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
