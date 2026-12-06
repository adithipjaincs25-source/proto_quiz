import {
  boolean,
  index,
  integer,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import { agentRoleEnum, teamStatusEnum } from './enums.js';
import { users } from './auth.js';

export const teams = pgTable(
  'teams',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    name: text('name').notNull().unique(),
    inviteCode: text('invite_code').notNull().unique(),
    status: teamStatusEnum('status').notNull().default('forming'),
    readyA: boolean('ready_a').notNull().default(false),
    readyB: boolean('ready_b').notNull().default(false),
    swapRequestedBy: uuid('swap_requested_by').references(() => users.id, {
      onDelete: 'set null',
    }),
    startedAt: timestamp('started_at', { withTimezone: true }),
    endedAt: timestamp('ended_at', { withTimezone: true }),
    finalScore: integer('final_score').notNull().default(0),
    version: integer('version').notNull().default(1),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_teams_status').on(table.status),
    index('idx_teams_final_score').on(table.finalScore),
  ],
);

export const teamMembers = pgTable(
  'team_members',
  {
    teamId: uuid('team_id')
      .notNull()
      .references(() => teams.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .unique()
      .references(() => users.id, { onDelete: 'cascade' }),
    agentRole: agentRoleEnum('agent_role').notNull(),
    joinedAt: timestamp('joined_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.teamId, table.userId] }),
    unique('uq_team_members_team_role').on(table.teamId, table.agentRole),
  ],
);
