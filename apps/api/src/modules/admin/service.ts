import { randomInt } from 'node:crypto';
import { z } from 'zod';
import { parseStrictCsv, serializeCsv } from '@/lib/csv.js';
import { generateTempPassword, hashPassword } from '@/lib/crypto.js';
import { AppError } from '@/lib/errors.js';
import { containsProfanity } from '@/lib/profanity.js';
import { toWhitelistedUser } from '@/modules/auth/service.js';
import { teamNameSchema } from '@/modules/teams/schema.js';
import { activeSessionRedisKey, type AgentRole, type UserRole } from '@/plugins/auth.js';
import type { RedisLike } from '@/plugins/redis.js';
import { AdminRepo } from './repo.js';

const INVITE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function genCode(): string {
  let code = '';
  for (let i = 0; i < 6; i++) code += INVITE_ALPHABET[randomInt(INVITE_ALPHABET.length)];
  return code;
}

const emailValidator = z.string().email().max(255);

export class AdminService {
  constructor(
    private readonly repo: AdminRepo,
    private readonly redis: RedisLike,
  ) {}

  async listUsers(filter: {
    q?: string | undefined;
    role?: UserRole | undefined;
    isActive?: boolean | undefined;
    disqualified?: boolean | undefined;
    page: number;
    limit: number;
  }) {
    const { rows, total } = await this.repo.listUsers(filter);
    return {
      users: rows.map(toWhitelistedUser),
      total,
      page: filter.page,
      limit: filter.limit,
    };
  }

  async updateUser(input: {
    actorId: string;
    actorRole: string;
    ip: string;
    targetUserId: string;
    patch: {
      displayName?: string | undefined;
      rollNo?: string | null | undefined;
      role?: UserRole | undefined;
      isActive?: boolean | undefined;
      disqualified?: boolean | undefined;
    };
  }) {
    const updated = await this.repo.updateUser(input.targetUserId, input.patch);
    if (!updated) {
      throw new AppError(404, 'USER_NOT_FOUND', 'User not found');
    }

    if (input.patch.isActive === false || input.patch.disqualified === true) {
      await this.repo.softDeleteUser(input.targetUserId).catch(() => undefined);
      await this.redis.del(activeSessionRedisKey(input.targetUserId)).catch(() => undefined);
    }

    await this.repo.appendAuditLog({
      actorId: input.actorId,
      actorRole: input.actorRole,
      action: 'admin.update_user',
      targetType: 'user',
      targetId: input.targetUserId,
      meta: input.patch,
      ip: input.ip,
    });

    return toWhitelistedUser(updated);
  }

  async softDeleteUser(input: {
    actorId: string;
    actorRole: string;
    ip: string;
    targetUserId: string;
  }) {
    const ok = await this.repo.softDeleteUser(input.targetUserId);
    if (!ok) {
      throw new AppError(404, 'USER_NOT_FOUND', 'User not found');
    }
    await this.redis.del(activeSessionRedisKey(input.targetUserId)).catch(() => undefined);
    await this.repo.appendAuditLog({
      actorId: input.actorId,
      actorRole: input.actorRole,
      action: 'admin.soft_delete_user',
      targetType: 'user',
      targetId: input.targetUserId,
      meta: {},
      ip: input.ip,
    });
  }

  async importUsersCsv(input: {
    actorId: string;
    actorRole: string;
    ip: string;
    csv: string;
    dryRun: boolean;
  }) {
    const parsed = parseStrictCsv(input.csv, ['email', 'display_name', 'roll_no', 'role']);
    const errors: Array<{ row: number; field: string; message: string }> = [];
    const seenEmails = new Set<string>();
    const validRecords: Array<{
      email: string;
      displayName: string;
      rollNo: string;
      role: UserRole;
    }> = [];

    const candidateEmails = parsed.rows
      .map((r) => r.values.email?.toLowerCase() ?? '')
      .filter(Boolean);
    const existingEmails = await this.repo.findExistingEmails(candidateEmails);

    for (const row of parsed.rows) {
      const email = (row.values.email ?? '').toLowerCase();
      const displayName = row.values.display_name ?? '';
      const rollNo = row.values.roll_no ?? '';
      const roleRaw = (row.values.role || 'participant').toLowerCase();

      if (!emailValidator.safeParse(email).success) {
        errors.push({ row: row.rowNumber, field: 'email', message: 'Invalid email address' });
        continue;
      }
      if (seenEmails.has(email)) {
        errors.push({ row: row.rowNumber, field: 'email', message: 'Duplicate email in CSV' });
        continue;
      }
      if (existingEmails.has(email)) {
        errors.push({ row: row.rowNumber, field: 'email', message: 'Email already exists' });
        continue;
      }
      seenEmails.add(email);

      if (displayName.length < 2 || displayName.length > 100) {
        errors.push({
          row: row.rowNumber,
          field: 'display_name',
          message: 'Display name must be 2-100 characters',
        });
        continue;
      }
      if (rollNo.length < 1 || rollNo.length > 64) {
        errors.push({
          row: row.rowNumber,
          field: 'roll_no',
          message: 'Roll number is required (1-64 chars)',
        });
        continue;
      }
      if (roleRaw !== 'participant' && roleRaw !== 'judge') {
        errors.push({
          row: row.rowNumber,
          field: 'role',
          message: 'CSV import role must be participant or judge',
        });
        continue;
      }

      validRecords.push({
        email,
        displayName,
        rollNo,
        role: roleRaw as UserRole,
      });
    }

    if (input.dryRun) {
      return {
        dryRun: true,
        valid: errors.length === 0,
        totalRows: parsed.rows.length,
        validRows: validRecords.length,
        errors,
      };
    }

    if (errors.length > 0) {
      throw new AppError(400, 'CSV_VALIDATION_FAILED', 'CSV import aborted due to row errors', {
        errors,
      });
    }

    const prepared = await Promise.all(
      validRecords.map(async (r) => {
        const tempPassword = generateTempPassword(10);
        const passwordHash = await hashPassword(tempPassword);
        return { ...r, tempPassword, passwordHash };
      }),
    );

    const createdCount = await this.repo.bulkCreateUsers(
      prepared.map((p) => ({
        email: p.email,
        displayName: p.displayName,
        rollNo: p.rollNo,
        role: p.role,
        passwordHash: p.passwordHash,
      })),
    );

    await this.repo.appendAuditLog({
      actorId: input.actorId,
      actorRole: input.actorRole,
      action: 'admin.import_users',
      targetType: 'users',
      targetId: null,
      meta: { createdCount },
      ip: input.ip,
    });

    const credentialsCsv = serializeCsv(
      ['email', 'display_name', 'roll_no', 'temp_password'],
      prepared.map((p) => [p.email, p.displayName, p.rollNo, p.tempPassword]),
    );

    return {
      dryRun: false,
      valid: true,
      totalRows: parsed.rows.length,
      validRows: validRecords.length,
      errors: [],
      createdCount,
      credentialsCsv,
    };
  }

  async importTeamsCsv(input: {
    actorId: string;
    actorRole: string;
    ip: string;
    csv: string;
    dryRun: boolean;
  }) {
    const parsed = parseStrictCsv(input.csv, ['team_name', 'agent1_email', 'agent2_email']);
    const errors: Array<{ row: number; field: string; message: string }> = [];

    const allEmails = new Set<string>();
    const allNames: string[] = [];
    for (const r of parsed.rows) {
      if (r.values.team_name) allNames.push(r.values.team_name);
      if (r.values.agent1_email) allEmails.add(r.values.agent1_email.toLowerCase());
      if (r.values.agent2_email) allEmails.add(r.values.agent2_email.toLowerCase());
    }

    const [existingNames, userMap] = await Promise.all([
      this.repo.findExistingTeamNames(allNames),
      this.repo.findUsersAndMembershipsByEmails([...allEmails]),
    ]);

    const seenNames = new Set<string>();
    const seenUsers = new Set<string>();
    const validTeams: Array<{
      name: string;
      inviteCode: string;
      agent1UserId: string;
      agent2UserId?: string | undefined;
    }> = [];

    for (const row of parsed.rows) {
      const name = row.values.team_name ?? '';
      const a1 = (row.values.agent1_email ?? '').toLowerCase();
      const a2 = (row.values.agent2_email ?? '').toLowerCase();

      if (!teamNameSchema.safeParse(name).success || containsProfanity(name)) {
        errors.push({ row: row.rowNumber, field: 'team_name', message: 'Invalid team name' });
        continue;
      }
      if (seenNames.has(name.toLowerCase()) || existingNames.has(name.toLowerCase())) {
        errors.push({ row: row.rowNumber, field: 'team_name', message: 'Duplicate team name' });
        continue;
      }
      seenNames.add(name.toLowerCase());

      const u1 = userMap.get(a1);
      if (!u1 || u1.inTeam || seenUsers.has(u1.userId)) {
        errors.push({
          row: row.rowNumber,
          field: 'agent1_email',
          message: 'Agent 1 user missing or already assigned to a team',
        });
        continue;
      }

      let u2Id: string | undefined;
      if (a2) {
        if (a2 === a1) {
          errors.push({
            row: row.rowNumber,
            field: 'agent2_email',
            message: 'Agent 2 must be different from Agent 1',
          });
          continue;
        }
        const u2 = userMap.get(a2);
        if (!u2 || u2.inTeam || seenUsers.has(u2.userId)) {
          errors.push({
            row: row.rowNumber,
            field: 'agent2_email',
            message: 'Agent 2 user missing or already assigned to a team',
          });
          continue;
        }
        u2Id = u2.userId;
        seenUsers.add(u2.userId);
      }

      seenUsers.add(u1.userId);
      validTeams.push({
        name,
        inviteCode: genCode(),
        agent1UserId: u1.userId,
        agent2UserId: u2Id,
      });
    }

    if (input.dryRun) {
      return {
        dryRun: true,
        valid: errors.length === 0,
        totalRows: parsed.rows.length,
        validRows: validTeams.length,
        errors,
      };
    }

    if (errors.length > 0) {
      throw new AppError(400, 'CSV_VALIDATION_FAILED', 'Team CSV import aborted due to row errors', {
        errors,
      });
    }

    const createdCount = await this.repo.bulkCreateTeams(validTeams);
    await this.repo.appendAuditLog({
      actorId: input.actorId,
      actorRole: input.actorRole,
      action: 'admin.import_teams',
      targetType: 'teams',
      targetId: null,
      meta: { createdCount },
      ip: input.ip,
    });

    return {
      dryRun: false,
      valid: true,
      totalRows: parsed.rows.length,
      validRows: validTeams.length,
      errors: [],
      createdCount,
    };
  }

  async listTeams(filter: {
    q?: string | undefined;
    status?: 'forming' | 'ready' | 'playing' | 'finished' | 'disqualified' | undefined;
    page: number;
    limit: number;
  }) {
    const res = await this.repo.listTeams(filter);
    return {
      teams: res.teams.map((t) => ({
        id: t.id,
        name: t.name,
        inviteCode: t.inviteCode,
        status: t.status,
        readyA: t.readyA,
        readyB: t.readyB,
        finalScore: t.finalScore,
        startedAt: t.startedAt?.toISOString() ?? null,
        endedAt: t.endedAt?.toISOString() ?? null,
        members: res.members
          .filter((m) => m.teamId === t.id)
          .map((m) => ({
            userId: m.userId,
            email: m.email,
            displayName: m.displayName,
            rollNo: m.rollNo,
            agentRole: m.agentRole,
            ready: m.agentRole === 'agent1' ? t.readyA : t.readyB,
          })),
      })),
      total: res.total,
      page: filter.page,
      limit: filter.limit,
    };
  }

  async getTeam(teamId: string) {
    const res = await this.repo.getTeamById(teamId);
    if (!res) throw new AppError(404, 'TEAM_NOT_FOUND', 'Team not found');
    const t = res.team;
    return {
      id: t.id,
      name: t.name,
      inviteCode: t.inviteCode,
      status: t.status,
      readyA: t.readyA,
      readyB: t.readyB,
      finalScore: t.finalScore,
      startedAt: t.startedAt?.toISOString() ?? null,
      endedAt: t.endedAt?.toISOString() ?? null,
      members: res.members.map((m) => ({
        userId: m.userId,
        email: m.email,
        displayName: m.displayName,
        rollNo: m.rollNo,
        agentRole: m.agentRole,
        ready: m.agentRole === 'agent1' ? t.readyA : t.readyB,
      })),
    };
  }

  async mergeTeams(input: {
    actorId: string;
    actorRole: string;
    ip: string;
    sourceId: string;
    targetId: string;
  }) {
    if (input.sourceId === input.targetId) {
      throw new AppError(400, 'BAD_REQUEST', 'Cannot merge a team into itself');
    }
    try {
      await this.repo.mergeTeams(input.sourceId, input.targetId);
    } catch (err) {
      if (err instanceof Error) {
        if (err.message === 'TEAM_NOT_FOUND') throw new AppError(404, 'TEAM_NOT_FOUND', 'Team not found');
        if (err.message === 'TEAM_LIVE') throw new AppError(409, 'TEAM_LIVE', 'Cannot merge a live team');
        if (err.message === 'MERGE_EXCEEDS_CAP') {
          throw new AppError(409, 'TEAM_FULL', 'Merged team would exceed 2 members');
        }
      }
      throw err;
    }

    await this.repo.appendAuditLog({
      actorId: input.actorId,
      actorRole: input.actorRole,
      action: 'admin.merge_teams',
      targetType: 'team',
      targetId: input.targetId,
      meta: { sourceId: input.sourceId },
      ip: input.ip,
    });
  }

  async moveMember(input: {
    actorId: string;
    actorRole: string;
    ip: string;
    sourceTeamId: string;
    userId: string;
    targetTeamId: string;
    agentRole?: AgentRole | undefined;
  }) {
    try {
      await this.repo.moveMember(input);
    } catch (err) {
      if (err instanceof Error) {
        if (err.message === 'TEAM_NOT_FOUND') throw new AppError(404, 'TEAM_NOT_FOUND', 'Team not found');
        if (err.message === 'TEAM_LIVE') throw new AppError(409, 'TEAM_LIVE', 'Cannot modify a live team');
        if (err.message === 'TARGET_FULL') throw new AppError(409, 'TEAM_FULL', 'Target team is full');
        if (err.message === 'MEMBER_NOT_FOUND') {
          throw new AppError(404, 'MEMBER_NOT_FOUND', 'Member not found on source team');
        }
      }
      throw err;
    }

    await this.repo.appendAuditLog({
      actorId: input.actorId,
      actorRole: input.actorRole,
      action: 'admin.move_member',
      targetType: 'team',
      targetId: input.targetTeamId,
      meta: { sourceTeamId: input.sourceTeamId, userId: input.userId },
      ip: input.ip,
    });
  }

  async disbandTeam(input: { actorId: string; actorRole: string; ip: string; teamId: string }) {
    try {
      await this.repo.disbandTeam(input.teamId);
    } catch (err) {
      if (err instanceof Error) {
        if (err.message === 'TEAM_NOT_FOUND') throw new AppError(404, 'TEAM_NOT_FOUND', 'Team not found');
        if (err.message === 'TEAM_LIVE') throw new AppError(409, 'TEAM_LIVE', 'Cannot disband a live team');
      }
      throw err;
    }
    await this.repo.appendAuditLog({
      actorId: input.actorId,
      actorRole: input.actorRole,
      action: 'admin.disband_team',
      targetType: 'team',
      targetId: input.teamId,
      meta: {},
      ip: input.ip,
    });
  }

  async forceReadyTeam(input: { actorId: string; actorRole: string; ip: string; teamId: string }) {
    try {
      await this.repo.forceReadyTeam(input.teamId);
    } catch (err) {
      if (err instanceof Error) {
        if (err.message === 'TEAM_NOT_FOUND') throw new AppError(404, 'TEAM_NOT_FOUND', 'Team not found');
        if (err.message === 'NEED_TWO_MEMBERS') {
          throw new AppError(409, 'NEED_TWO_MEMBERS', 'Team must have 2 members');
        }
        if (err.message === 'INVALID_STATE') {
          throw new AppError(409, 'INVALID_STATE', 'Team cannot be marked ready in its current state');
        }
      }
      throw err;
    }
    await this.repo.appendAuditLog({
      actorId: input.actorId,
      actorRole: input.actorRole,
      action: 'admin.force_ready_team',
      targetType: 'team',
      targetId: input.teamId,
      meta: {},
      ip: input.ip,
    });
  }
}
