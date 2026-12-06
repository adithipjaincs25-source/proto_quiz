import { and, eq, inArray, sql } from 'drizzle-orm';
import type { DbClient } from '@/db/index.js';
import { missions, teamMembers, teams, users } from '@/db/schema/index.js';
import type { AgentRole } from '@/plugins/auth.js';

export interface TeamRow {
  id: string;
  name: string;
  inviteCode: string;
  status: 'forming' | 'ready' | 'playing' | 'finished' | 'disqualified';
  readyA: boolean;
  readyB: boolean;
  swapRequestedBy: string | null;
  startedAt: Date | null;
  finalScore: number;
  version: number;
}

export interface TeamMemberView {
  userId: string;
  displayName: string;
  agentRole: AgentRole;
}

export class TeamsRepo {
  constructor(private readonly db: DbClient) {}

  async hasLiveOrStartedMission(): Promise<boolean> {
    const [row] = await this.db
      .select({ id: missions.id })
      .from(missions)
      .where(inArray(missions.status, ['live', 'paused', 'ended', 'frozen']))
      .limit(1);
    return Boolean(row);
  }

  async getTeamViewById(teamId: string): Promise<{ team: TeamRow; members: TeamMemberView[] } | null> {
    const [team] = await this.db
      .select()
      .from(teams)
      .where(eq(teams.id, teamId))
      .limit(1);
    if (!team) return null;

    const members = await this.db
      .select({
        userId: teamMembers.userId,
        displayName: users.displayName,
        agentRole: teamMembers.agentRole,
      })
      .from(teamMembers)
      .innerJoin(users, eq(users.id, teamMembers.userId))
      .where(eq(teamMembers.teamId, teamId));

    return { team, members };
  }

  async createTeamWithLeader(input: {
    name: string;
    inviteCode: string;
    userId: string;
  }): Promise<{ team: TeamRow; members: TeamMemberView[] }> {
    return this.db.transaction(async (tx) => {
      const [existingMembership] = await tx
        .select({ teamId: teamMembers.teamId })
        .from(teamMembers)
        .where(eq(teamMembers.userId, input.userId))
        .limit(1);
      if (existingMembership) {
        throw new Error('ALREADY_IN_TEAM');
      }

      const [team] = await tx
        .insert(teams)
        .values({
          name: input.name,
          inviteCode: input.inviteCode,
          status: 'forming',
        })
        .returning();

      await tx.insert(teamMembers).values({
        teamId: team!.id,
        userId: input.userId,
        agentRole: 'agent1',
      });

      const [user] = await tx
        .select({ displayName: users.displayName })
        .from(users)
        .where(eq(users.id, input.userId))
        .limit(1);

      return {
        team: team!,
        members: [
          {
            userId: input.userId,
            displayName: user!.displayName,
            agentRole: 'agent1',
          },
        ],
      };
    });
  }

  async joinTeamByCode(input: {
    code: string;
    userId: string;
  }): Promise<{ team: TeamRow; members: TeamMemberView[]; joinedRole: AgentRole }> {
    return this.db.transaction(async (tx) => {
      const [existingMembership] = await tx
        .select({ teamId: teamMembers.teamId })
        .from(teamMembers)
        .where(eq(teamMembers.userId, input.userId))
        .limit(1);
      if (existingMembership) {
        throw new Error('ALREADY_IN_TEAM');
      }

      // Lock the team row FOR UPDATE so concurrent joins serialize cleanly
      const locked = await tx.execute(
        sql`SELECT id, name, invite_code, status, ready_a, ready_b, swap_requested_by, started_at, final_score, version
            FROM teams WHERE invite_code = ${input.code} FOR UPDATE`,
      );

      const raw = locked.rows[0] as
        | {
            id: string;
            name: string;
            invite_code: string;
            status: TeamRow['status'];
            ready_a: boolean;
            ready_b: boolean;
            swap_requested_by: string | null;
            started_at: Date | null;
            final_score: number;
            version: number;
          }
        | undefined;

      if (!raw) {
        throw new Error('TEAM_NOT_FOUND');
      }

      if (
        raw.started_at !== null ||
        (raw.status !== 'forming' && raw.status !== 'ready')
      ) {
        throw new Error('MISSION_ALREADY_STARTED');
      }

      const currentMembers = await tx
        .select({
          userId: teamMembers.userId,
          agentRole: teamMembers.agentRole,
        })
        .from(teamMembers)
        .where(eq(teamMembers.teamId, raw.id));

      if (currentMembers.length >= 2) {
        throw new Error('TEAM_FULL');
      }

      const hasAgent1 = currentMembers.some((m) => m.agentRole === 'agent1');
      const assignedRole: AgentRole = hasAgent1 ? 'agent2' : 'agent1';

      await tx.insert(teamMembers).values({
        teamId: raw.id,
        userId: input.userId,
        agentRole: assignedRole,
      });

      const [updatedTeam] = await tx
        .update(teams)
        .set({
          status: 'forming',
          version: sql`${teams.version} + 1`,
        })
        .where(eq(teams.id, raw.id))
        .returning();

      const members = await tx
        .select({
          userId: teamMembers.userId,
          displayName: users.displayName,
          agentRole: teamMembers.agentRole,
        })
        .from(teamMembers)
        .innerJoin(users, eq(users.id, teamMembers.userId))
        .where(eq(teamMembers.teamId, raw.id));

      return {
        team: updatedTeam!,
        members,
        joinedRole: assignedRole,
      };
    });
  }

  async leaveTeam(teamId: string, userId: string): Promise<{ disbanded: boolean }> {
    return this.db.transaction(async (tx) => {
      const locked = await tx.execute(
        sql`SELECT id, status, started_at FROM teams WHERE id = ${teamId} FOR UPDATE`,
      );
      const raw = locked.rows[0] as
        | { id: string; status: TeamRow['status']; started_at: Date | null }
        | undefined;

      if (!raw) {
        throw new Error('TEAM_NOT_FOUND');
      }
      if (
        raw.started_at !== null ||
        (raw.status !== 'forming' && raw.status !== 'ready')
      ) {
        throw new Error('MISSION_ALREADY_STARTED');
      }

      const [removed] = await tx
        .delete(teamMembers)
        .where(and(eq(teamMembers.teamId, teamId), eq(teamMembers.userId, userId)))
        .returning({ agentRole: teamMembers.agentRole });

      if (!removed) {
        throw new Error('NOT_IN_TEAM');
      }

      const remaining = await tx
        .select({ userId: teamMembers.userId })
        .from(teamMembers)
        .where(eq(teamMembers.teamId, teamId));

      if (remaining.length === 0) {
        await tx.delete(teams).where(eq(teams.id, teamId));
        return { disbanded: true };
      }

      await tx
        .update(teams)
        .set({
          status: 'forming',
          swapRequestedBy: null,
          ...(removed.agentRole === 'agent1' ? { readyA: false } : { readyB: false }),
          version: sql`${teams.version} + 1`,
        })
        .where(eq(teams.id, teamId));

      return { disbanded: false };
    });
  }

  async renameTeam(teamId: string, name: string): Promise<{ team: TeamRow; members: TeamMemberView[] }> {
    return this.db.transaction(async (tx) => {
      const [updated] = await tx
        .update(teams)
        .set({ name, version: sql`${teams.version} + 1` })
        .where(eq(teams.id, teamId))
        .returning();

      if (!updated) {
        throw new Error('TEAM_NOT_FOUND');
      }

      const members = await tx
        .select({
          userId: teamMembers.userId,
          displayName: users.displayName,
          agentRole: teamMembers.agentRole,
        })
        .from(teamMembers)
        .innerJoin(users, eq(users.id, teamMembers.userId))
        .where(eq(teamMembers.teamId, teamId));

      return { team: updated, members };
    });
  }

  async requestOrConfirmRoleSwap(
    teamId: string,
    userId: string,
  ): Promise<{ swapped: boolean; team: TeamRow; members: TeamMemberView[] }> {
    return this.db.transaction(async (tx) => {
      const locked = await tx.execute(
        sql`SELECT id, status, started_at, swap_requested_by FROM teams WHERE id = ${teamId} FOR UPDATE`,
      );
      const raw = locked.rows[0] as
        | {
            id: string;
            status: TeamRow['status'];
            started_at: Date | null;
            swap_requested_by: string | null;
          }
        | undefined;

      if (!raw) throw new Error('TEAM_NOT_FOUND');
      if (
        raw.started_at !== null ||
        (raw.status !== 'forming' && raw.status !== 'ready')
      ) {
        throw new Error('MISSION_ALREADY_STARTED');
      }

      const currentMembers = await tx
        .select({
          userId: teamMembers.userId,
          agentRole: teamMembers.agentRole,
        })
        .from(teamMembers)
        .where(eq(teamMembers.teamId, teamId));

      if (currentMembers.length < 2) {
        throw new Error('NEED_TWO_MEMBERS');
      }

      let swapped = false;
      if (raw.swap_requested_by === null || raw.swap_requested_by === userId) {
        await tx
          .update(teams)
          .set({ swapRequestedBy: userId })
          .where(eq(teams.id, teamId));
      } else {
        // Partner confirmed: atomically delete and re-insert with swapped roles
        await tx.delete(teamMembers).where(eq(teamMembers.teamId, teamId));
        await tx.insert(teamMembers).values(
          currentMembers.map((m) => ({
            teamId,
            userId: m.userId,
            agentRole: (m.agentRole === 'agent1' ? 'agent2' : 'agent1') as AgentRole,
          })),
        );
        await tx
          .update(teams)
          .set({
            swapRequestedBy: null,
            readyA: false,
            readyB: false,
            status: 'forming',
            version: sql`${teams.version} + 1`,
          })
          .where(eq(teams.id, teamId));
        swapped = true;
      }

      const view = await this.getTeamViewWithTx(tx, teamId);
      return { swapped, ...view };
    });
  }

  async toggleReady(
    teamId: string,
    agentRole: AgentRole,
  ): Promise<{ team: TeamRow; members: TeamMemberView[] }> {
    return this.db.transaction(async (tx) => {
      const locked = await tx.execute(
        sql`SELECT id, status, started_at, ready_a, ready_b FROM teams WHERE id = ${teamId} FOR UPDATE`,
      );
      const raw = locked.rows[0] as
        | {
            id: string;
            status: TeamRow['status'];
            started_at: Date | null;
            ready_a: boolean;
            ready_b: boolean;
          }
        | undefined;

      if (!raw) throw new Error('TEAM_NOT_FOUND');
      if (
        raw.started_at !== null ||
        (raw.status !== 'forming' && raw.status !== 'ready')
      ) {
        throw new Error('MISSION_ALREADY_STARTED');
      }

      const currentMembers = await tx
        .select({ userId: teamMembers.userId })
        .from(teamMembers)
        .where(eq(teamMembers.teamId, teamId));

      const nextReadyA = agentRole === 'agent1' ? !raw.ready_a : raw.ready_a;
      const nextReadyB = agentRole === 'agent2' ? !raw.ready_b : raw.ready_b;
      const bothReady = currentMembers.length === 2 && nextReadyA && nextReadyB;

      await tx
        .update(teams)
        .set({
          readyA: nextReadyA,
          readyB: nextReadyB,
          status: bothReady ? 'ready' : 'forming',
          version: sql`${teams.version} + 1`,
        })
        .where(eq(teams.id, teamId));

      return this.getTeamViewWithTx(tx, teamId);
    });
  }

  private async getTeamViewWithTx(
    tx: Parameters<Parameters<DbClient['transaction']>[0]>[0],
    teamId: string,
  ): Promise<{ team: TeamRow; members: TeamMemberView[] }> {
    const [team] = await tx.select().from(teams).where(eq(teams.id, teamId)).limit(1);
    const members = await tx
      .select({
        userId: teamMembers.userId,
        displayName: users.displayName,
        agentRole: teamMembers.agentRole,
      })
      .from(teamMembers)
      .innerJoin(users, eq(users.id, teamMembers.userId))
      .where(eq(teamMembers.teamId, teamId));

    return { team: team!, members };
  }
}
