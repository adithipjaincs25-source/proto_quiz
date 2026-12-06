import { and, count, desc, eq, inArray, lt, sql } from 'drizzle-orm';
import type { DbClient } from '@/db/index.js';
import {
  announcements,
  boardItems,
  evidenceItems,
  findings,
  missions,
  stages,
  teamMembers,
  teamMessages,
  teamNotes,
  teamNoteVersions,
  teams,
  teamStageState,
  teamSuspects,
  teamTimelines,
  users,
} from '@/db/schema/index.js';

export class CollabRepo {
  constructor(private readonly db: DbClient) {}

  async getTeamMembers(teamId: string) {
    return this.db
      .select({
        userId: teamMembers.userId,
        displayName: users.displayName,
        agentRole: teamMembers.agentRole,
      })
      .from(teamMembers)
      .innerJoin(users, eq(users.id, teamMembers.userId))
      .where(eq(teamMembers.teamId, teamId));
  }

  async getUserTeamId(userId: string): Promise<string | null> {
    const [row] = await this.db
      .select({ teamId: teamMembers.teamId })
      .from(teamMembers)
      .where(eq(teamMembers.userId, userId))
      .limit(1);
    return row?.teamId ?? null;
  }

  async getNotes(teamId: string) {
    const [row] = await this.db
      .select()
      .from(teamNotes)
      .where(eq(teamNotes.teamId, teamId))
      .limit(1);
    return row ?? null;
  }

  async saveNotesOptimistic(input: {
    teamId: string;
    content: string;
    expectedVersion: number;
    userId: string;
  }): Promise<
    | { ok: true; content: string; version: number; updatedAt: Date }
    | { ok: false; currentContent: string; currentVersion: number }
  > {
    return this.db.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(teamNotes)
        .where(eq(teamNotes.teamId, input.teamId))
        .limit(1);

      if (!existing) {
        if (input.expectedVersion !== 0) {
          return { ok: false, currentContent: '', currentVersion: 0 };
        }
        const [inserted] = await tx
          .insert(teamNotes)
          .values({
            teamId: input.teamId,
            content: input.content,
            version: 1,
            updatedBy: input.userId,
          })
          .returning();

        await tx.insert(teamNoteVersions).values({
          teamId: input.teamId,
          version: 1,
          content: input.content,
          updatedBy: input.userId,
        });

        return {
          ok: true,
          content: inserted!.content,
          version: inserted!.version,
          updatedAt: inserted!.updatedAt,
        };
      }

      if (existing.version !== input.expectedVersion) {
        return {
          ok: false,
          currentContent: existing.content,
          currentVersion: existing.version,
        };
      }

      const nextVersion = existing.version + 1;
      const [updated] = await tx
        .update(teamNotes)
        .set({
          content: input.content,
          version: nextVersion,
          updatedBy: input.userId,
        })
        .where(and(eq(teamNotes.teamId, input.teamId), eq(teamNotes.version, input.expectedVersion)))
        .returning();

      if (!updated) {
        const [latest] = await tx
          .select()
          .from(teamNotes)
          .where(eq(teamNotes.teamId, input.teamId))
          .limit(1);
        return {
          ok: false,
          currentContent: latest?.content ?? '',
          currentVersion: latest?.version ?? 0,
        };
      }

      await tx.insert(teamNoteVersions).values({
        teamId: input.teamId,
        version: nextVersion,
        content: input.content,
        updatedBy: input.userId,
      });

      // Retain only the last 20 versions per team
      await tx.execute(sql`
        DELETE FROM team_note_versions
        WHERE id IN (
          SELECT id FROM team_note_versions
          WHERE team_id = ${input.teamId}
          ORDER BY version DESC
          OFFSET 20
        )
      `);

      return {
        ok: true,
        content: updated.content,
        version: updated.version,
        updatedAt: updated.updatedAt,
      };
    });
  }

  async listBoardItems(teamId: string) {
    return this.db.select().from(boardItems).where(eq(boardItems.teamId, teamId));
  }

  async countBoardItems(teamId: string): Promise<number> {
    const [row] = await this.db
      .select({ value: count() })
      .from(boardItems)
      .where(eq(boardItems.teamId, teamId));
    return Number(row?.value ?? 0);
  }

  async isEvidenceUnlockedForTeam(teamId: string, evidenceId: string): Promise<boolean> {
    const [row] = await this.db
      .select({ id: evidenceItems.id })
      .from(evidenceItems)
      .innerJoin(teamStageState, eq(teamStageState.stageId, evidenceItems.stageId))
      .where(
        and(
          eq(evidenceItems.id, evidenceId),
          eq(teamStageState.teamId, teamId),
          inArray(teamStageState.status, ['open', 'solved']),
        ),
      )
      .limit(1);
    return Boolean(row);
  }

  async createBoardItem(input: {
    teamId: string;
    kind: string;
    refEvidenceId: string | null;
    x: number;
    y: number;
    label: string;
    tag: 'none' | 'verified' | 'partial' | 'failed';
  }) {
    const [created] = await this.db.insert(boardItems).values(input).returning();
    return created!;
  }

  async updateBoardItemOptimistic(
    teamId: string,
    id: string,
    expectedVersion: number,
    patch: Partial<{ x: number; y: number; label: string; tag: 'none' | 'verified' | 'partial' | 'failed' }>,
  ) {
    const [existing] = await this.db
      .select({ id: boardItems.id })
      .from(boardItems)
      .where(and(eq(boardItems.id, id), eq(boardItems.teamId, teamId)))
      .limit(1);
    if (!existing) return { notFound: true, conflict: false, item: null };

    const [updated] = await this.db
      .update(boardItems)
      .set({ ...patch, version: sql`${boardItems.version} + 1` })
      .where(
        and(
          eq(boardItems.id, id),
          eq(boardItems.teamId, teamId),
          eq(boardItems.version, expectedVersion),
        ),
      )
      .returning();

    if (!updated) return { notFound: false, conflict: true, item: null };
    return { notFound: false, conflict: false, item: updated };
  }

  async deleteBoardItem(teamId: string, id: string): Promise<boolean> {
    const deleted = await this.db
      .delete(boardItems)
      .where(and(eq(boardItems.id, id), eq(boardItems.teamId, teamId)))
      .returning({ id: boardItems.id });
    return deleted.length > 0;
  }

  async createFinding(input: {
    teamId: string;
    fromUser: string;
    toUser: string;
    stageId: string;
    body: string;
  }) {
    const [created] = await this.db.insert(findings).values(input).returning();
    return created!;
  }

  async listFindings(teamId: string) {
    return this.db
      .select()
      .from(findings)
      .where(eq(findings.teamId, teamId))
      .orderBy(desc(findings.createdAt))
      .limit(100);
  }

  async createChatMessage(input: { teamId: string; userId: string; body: string }) {
    return this.db.transaction(async (tx) => {
      const [created] = await tx.insert(teamMessages).values(input).returning();

      // Retain last 200 messages per team
      await tx.execute(sql`
        DELETE FROM team_messages
        WHERE id IN (
          SELECT id FROM team_messages
          WHERE team_id = ${input.teamId}
          ORDER BY created_at DESC
          OFFSET 200
        )
      `);

      const [user] = await tx
        .select({ displayName: users.displayName })
        .from(users)
        .where(eq(users.id, input.userId))
        .limit(1);

      return { ...created!, displayName: user!.displayName };
    });
  }

  async listChatMessages(teamId: string, cursor?: Date, limit = 50) {
    const conditions = [eq(teamMessages.teamId, teamId)];
    if (cursor) {
      conditions.push(lt(teamMessages.createdAt, cursor));
    }

    return this.db
      .select({
        id: teamMessages.id,
        userId: teamMessages.userId,
        displayName: users.displayName,
        body: teamMessages.body,
        createdAt: teamMessages.createdAt,
      })
      .from(teamMessages)
      .innerJoin(users, eq(users.id, teamMessages.userId))
      .where(and(...conditions))
      .orderBy(desc(teamMessages.createdAt))
      .limit(limit);
  }

  async getTimeline(teamId: string) {
    const [row] = await this.db
      .select()
      .from(teamTimelines)
      .where(eq(teamTimelines.teamId, teamId))
      .limit(1);
    return row ?? null;
  }

  async saveTimelineOptimistic(input: {
    teamId: string;
    entries: unknown[];
    expectedVersion: number;
    userId: string;
  }) {
    return this.db.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(teamTimelines)
        .where(eq(teamTimelines.teamId, input.teamId))
        .limit(1);

      if (!existing) {
        if (input.expectedVersion !== 0) return { conflict: true, row: null };
        const [inserted] = await tx
          .insert(teamTimelines)
          .values({
            teamId: input.teamId,
            entries: input.entries,
            version: 1,
            updatedBy: input.userId,
          })
          .returning();
        return { conflict: false, row: inserted! };
      }

      const [updated] = await tx
        .update(teamTimelines)
        .set({
          entries: input.entries,
          version: sql`${teamTimelines.version} + 1`,
          updatedBy: input.userId,
        })
        .where(
          and(
            eq(teamTimelines.teamId, input.teamId),
            eq(teamTimelines.version, input.expectedVersion),
          ),
        )
        .returning();

      if (!updated) return { conflict: true, row: null };
      return { conflict: false, row: updated };
    });
  }

  async getSuspects(teamId: string) {
    const [row] = await this.db
      .select()
      .from(teamSuspects)
      .where(eq(teamSuspects.teamId, teamId))
      .limit(1);
    return row ?? null;
  }

  async saveSuspectsOptimistic(input: {
    teamId: string;
    entries: unknown[];
    expectedVersion: number;
    userId: string;
  }) {
    return this.db.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(teamSuspects)
        .where(eq(teamSuspects.teamId, input.teamId))
        .limit(1);

      if (!existing) {
        if (input.expectedVersion !== 0) return { conflict: true, row: null };
        const [inserted] = await tx
          .insert(teamSuspects)
          .values({
            teamId: input.teamId,
            entries: input.entries,
            version: 1,
            updatedBy: input.userId,
          })
          .returning();
        return { conflict: false, row: inserted! };
      }

      const [updated] = await tx
        .update(teamSuspects)
        .set({
          entries: input.entries,
          version: sql`${teamSuspects.version} + 1`,
          updatedBy: input.userId,
        })
        .where(
          and(
            eq(teamSuspects.teamId, input.teamId),
            eq(teamSuspects.version, input.expectedVersion),
          ),
        )
        .returning();

      if (!updated) return { conflict: true, row: null };
      return { conflict: false, row: updated };
    });
  }

  async createAnnouncement(input: {
    missionId: string;
    body: string;
    audience: { type: 'all' } | { type: 'teams'; teamIds: string[] };
    createdBy: string;
  }) {
    const [created] = await this.db.insert(announcements).values(input).returning();
    return created!;
  }

  async listAnnouncements(teamId: string | null) {
    const rows = await this.db
      .select()
      .from(announcements)
      .orderBy(desc(announcements.createdAt))
      .limit(50);

    return rows.filter((a) => {
      const aud = a.audience as { type?: string; teamIds?: string[] };
      if (aud?.type === 'all') return true;
      if (aud?.type === 'teams' && teamId && Array.isArray(aud.teamIds)) {
        return aud.teamIds.includes(teamId);
      }
      return false;
    });
  }

  async setLiveFeedEnabled(enabled: boolean): Promise<boolean> {
    const [latest] = await this.db
      .select({ id: missions.id })
      .from(missions)
      .orderBy(desc(missions.createdAt))
      .limit(1);
    if (!latest) return false;
    await this.db
      .update(missions)
      .set({ liveFeedEnabled: enabled })
      .where(eq(missions.id, latest.id));
    return true;
  }

  async getPublicLiveFeed() {
    const [latest] = await this.db
      .select({ id: missions.id, liveFeedEnabled: missions.liveFeedEnabled })
      .from(missions)
      .orderBy(desc(missions.createdAt))
      .limit(1);

    if (!latest || !latest.liveFeedEnabled) {
      return { enabled: false, events: [] };
    }

    const rows = await this.db
      .select({
        teamName: teams.name,
        stagePosition: stages.position,
        solvedAt: teamStageState.solvedAt,
      })
      .from(teamStageState)
      .innerJoin(teams, eq(teams.id, teamStageState.teamId))
      .innerJoin(stages, eq(stages.id, teamStageState.stageId))
      .where(
        and(
          eq(stages.missionId, latest.id),
          eq(teamStageState.status, 'solved'),
          sql`${teamStageState.solvedAt} IS NOT NULL`,
        ),
      )
      .orderBy(desc(teamStageState.solvedAt))
      .limit(30);

    return {
      enabled: true,
      events: rows.map((r) => ({
        teamName: r.teamName,
        stagePosition: r.stagePosition,
        solvedAt: r.solvedAt!.toISOString(),
      })),
    };
  }
}
