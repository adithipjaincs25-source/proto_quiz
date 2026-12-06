import { randomInt } from 'node:crypto';
import { AppError } from '@/lib/errors.js';
import type { EventBus } from '@/lib/events.js';
import { containsProfanity } from '@/lib/profanity.js';
import type { AgentRole } from '@/plugins/auth.js';
import { TeamsRepo, type TeamMemberView, type TeamRow } from './repo.js';
import type { WhitelistedTeam } from './schema.js';

const INVITE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function generateInviteCode(length = 6): string {
  let code = '';
  for (let i = 0; i < length; i++) {
    code += INVITE_ALPHABET[randomInt(INVITE_ALPHABET.length)];
  }
  return code;
}

function isPgUniqueError(err: unknown): { isUnique: boolean; constraint?: string } {
  if (typeof err === 'object' && err !== null && 'code' in err) {
    const pgErr = err as { code?: string; constraint?: string };
    if (pgErr.code === '23505') {
      return {
        isUnique: true,
        ...(pgErr.constraint ? { constraint: pgErr.constraint } : {}),
      };
    }
  }
  return { isUnique: false };
}

export function toWhitelistedTeam(team: TeamRow, members: TeamMemberView[]): WhitelistedTeam {
  return {
    id: team.id,
    name: team.name,
    inviteCode: team.inviteCode,
    status: team.status,
    readyA: team.readyA,
    readyB: team.readyB,
    swapPending: team.swapRequestedBy !== null,
    finalScore: team.finalScore,
    members: members.map((m) => ({
      displayName: m.displayName,
      agentRole: m.agentRole,
      ready: m.agentRole === 'agent1' ? team.readyA : team.readyB,
    })),
  };
}

export class TeamsService {
  constructor(
    private readonly repo: TeamsRepo,
    private readonly eventBus: EventBus,
  ) {}

  async createTeam(userId: string, name: string): Promise<WhitelistedTeam> {
    if (containsProfanity(name)) {
      throw new AppError(400, 'INVALID_TEAM_NAME', 'Team name contains inappropriate language');
    }

    for (let attempt = 0; attempt < 5; attempt++) {
      const inviteCode = generateInviteCode(6);
      try {
        const result = await this.repo.createTeamWithLeader({
          name,
          inviteCode,
          userId,
        });
        return toWhitelistedTeam(result.team, result.members);
      } catch (err) {
        if (err instanceof Error && err.message === 'ALREADY_IN_TEAM') {
          throw new AppError(409, 'ALREADY_IN_TEAM', 'You are already a member of a team');
        }
        const pg = isPgUniqueError(err);
        if (pg.isUnique && pg.constraint?.includes('invite_code')) {
          continue;
        }
        if (pg.isUnique) {
          throw new AppError(409, 'TEAM_NAME_EXISTS', 'A team with this name already exists');
        }
        throw err;
      }
    }

    throw new AppError(500, 'INVITE_CODE_EXHAUSTED', 'Could not generate a unique invite code');
  }

  async joinTeam(userId: string, code: string): Promise<WhitelistedTeam> {
    if (await this.repo.hasLiveOrStartedMission()) {
      throw new AppError(409, 'MISSION_ALREADY_STARTED', 'Cannot join teams after mission start');
    }

    try {
      const result = await this.repo.joinTeamByCode({ code, userId });
      const view = toWhitelistedTeam(result.team, result.members);
      await this.eventBus.publishTeamEvent(result.team.id, 'team.member_joined', {
        agentRole: result.joinedRole,
        team: view,
      });
      return view;
    } catch (err) {
      if (err instanceof Error) {
        if (err.message === 'TEAM_NOT_FOUND') {
          throw new AppError(404, 'TEAM_NOT_FOUND', 'Invalid invite code');
        }
        if (err.message === 'ALREADY_IN_TEAM') {
          throw new AppError(409, 'ALREADY_IN_TEAM', 'You are already a member of a team');
        }
        if (err.message === 'TEAM_FULL') {
          throw new AppError(409, 'TEAM_FULL', 'Team already has 2 members');
        }
        if (err.message === 'MISSION_ALREADY_STARTED') {
          throw new AppError(409, 'MISSION_ALREADY_STARTED', 'Team has already started');
        }
      }
      throw err;
    }
  }

  async leaveTeam(teamId: string, userId: string): Promise<void> {
    try {
      const res = await this.repo.leaveTeam(teamId, userId);
      if (!res.disbanded) {
        await this.eventBus.publishTeamEvent(teamId, 'team.member_left', { teamId });
      }
    } catch (err) {
      if (err instanceof Error) {
        if (err.message === 'MISSION_ALREADY_STARTED') {
          throw new AppError(409, 'MISSION_ALREADY_STARTED', 'Cannot leave after team has started');
        }
        if (err.message === 'TEAM_NOT_FOUND' || err.message === 'NOT_IN_TEAM') {
          throw new AppError(404, 'TEAM_NOT_FOUND', 'Team membership not found');
        }
      }
      throw err;
    }
  }

  async renameTeam(teamId: string, name: string): Promise<WhitelistedTeam> {
    if (containsProfanity(name)) {
      throw new AppError(400, 'INVALID_TEAM_NAME', 'Team name contains inappropriate language');
    }

    try {
      const result = await this.repo.renameTeam(teamId, name);
      const view = toWhitelistedTeam(result.team, result.members);
      await this.eventBus.publishTeamEvent(teamId, 'team.renamed', { name: view.name });
      return view;
    } catch (err) {
      if (isPgUniqueError(err).isUnique) {
        throw new AppError(409, 'TEAM_NAME_EXISTS', 'A team with this name already exists');
      }
      throw err;
    }
  }

  async swapRoles(
    teamId: string,
    userId: string,
  ): Promise<{ status: 'pending' | 'swapped'; team: WhitelistedTeam }> {
    try {
      const result = await this.repo.requestOrConfirmRoleSwap(teamId, userId);
      const view = toWhitelistedTeam(result.team, result.members);
      if (result.swapped) {
        await this.eventBus.publishTeamEvent(teamId, 'team.roles_changed', { team: view });
      }
      return {
        status: result.swapped ? 'swapped' : 'pending',
        team: view,
      };
    } catch (err) {
      if (err instanceof Error) {
        if (err.message === 'MISSION_ALREADY_STARTED') {
          throw new AppError(409, 'MISSION_ALREADY_STARTED', 'Cannot swap roles after start');
        }
        if (err.message === 'NEED_TWO_MEMBERS') {
          throw new AppError(409, 'NEED_TWO_MEMBERS', 'Both agents must be on the team to swap roles');
        }
      }
      throw err;
    }
  }

  async toggleReady(teamId: string, agentRole: AgentRole): Promise<WhitelistedTeam> {
    try {
      const result = await this.repo.toggleReady(teamId, agentRole);
      const view = toWhitelistedTeam(result.team, result.members);
      await this.eventBus.publishTeamEvent(teamId, 'team.ready_changed', {
        status: view.status,
        readyA: view.readyA,
        readyB: view.readyB,
      });
      return view;
    } catch (err) {
      if (err instanceof Error && err.message === 'MISSION_ALREADY_STARTED') {
        throw new AppError(409, 'MISSION_ALREADY_STARTED', 'Cannot change ready state after start');
      }
      throw err;
    }
  }

  async getMyTeam(teamId: string): Promise<WhitelistedTeam> {
    const result = await this.repo.getTeamViewById(teamId);
    if (!result) {
      throw new AppError(404, 'TEAM_NOT_FOUND', 'Team not found');
    }
    return toWhitelistedTeam(result.team, result.members);
  }
}
