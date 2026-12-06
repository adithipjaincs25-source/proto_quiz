import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import { scoreReasonEnum, teamStageStatusEnum } from './enums.js';
import { users } from './auth.js';
import { stages } from './mission.js';
import { teams } from './teams.js';

export const teamStageState = pgTable(
  'team_stage_state',
  {
    teamId: uuid('team_id')
      .notNull()
      .references(() => teams.id, { onDelete: 'cascade' }),
    stageId: uuid('stage_id')
      .notNull()
      .references(() => stages.id, { onDelete: 'cascade' }),
    status: teamStageStatusEnum('status').notNull().default('locked'),
    openedAt: timestamp('opened_at', { withTimezone: true }),
    solvedAt: timestamp('solved_at', { withTimezone: true }),
    wrongAttempts: integer('wrong_attempts').notNull().default(0),
    pointsAwarded: integer('points_awarded').notNull().default(0),
    version: integer('version').notNull().default(1),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.teamId, table.stageId] }),
    index('idx_team_stage_state_status').on(table.teamId, table.status),
    check('chk_tss_wrong_attempts_non_neg', sql`${table.wrongAttempts} >= 0`),
    check('chk_tss_points_non_neg', sql`${table.pointsAwarded} >= 0`),
  ],
);

export const submissions = pgTable(
  'submissions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    teamId: uuid('team_id')
      .notNull()
      .references(() => teams.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    stageId: uuid('stage_id')
      .notNull()
      .references(() => stages.id, { onDelete: 'cascade' }),
    idempotencyKey: text('idempotency_key').notNull(),
    payloadHmac: jsonb('payload_hmac').notNull(),
    correctFields: text('correct_fields').array().notNull().default(sql`'{}'::text[]`),
    isCorrect: boolean('is_correct').notNull(),
    pointsDelta: integer('points_delta').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique('uq_submissions_idempotency').on(table.teamId, table.stageId, table.idempotencyKey),
    index('idx_submissions_team_stage_created').on(table.teamId, table.stageId, table.createdAt),
    index('idx_submissions_created_at').on(table.createdAt),
  ],
);

export const hintUsage = pgTable(
  'hint_usage',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    teamId: uuid('team_id')
      .notNull()
      .references(() => teams.id, { onDelete: 'cascade' }),
    stageId: uuid('stage_id')
      .notNull()
      .references(() => stages.id, { onDelete: 'cascade' }),
    level: integer('level').notNull(),
    costPoints: integer('cost_points').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique('uq_hint_usage_team_stage_level').on(table.teamId, table.stageId, table.level),
    check('chk_hint_usage_level_range', sql`${table.level} BETWEEN 1 AND 3`),
    check('chk_hint_usage_cost_non_neg', sql`${table.costPoints} >= 0`),
  ],
);

export const scoreEvents = pgTable(
  'score_events',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    teamId: uuid('team_id')
      .notNull()
      .references(() => teams.id, { onDelete: 'cascade' }),
    stageId: uuid('stage_id').references(() => stages.id, { onDelete: 'set null' }),
    delta: integer('delta').notNull(),
    reason: scoreReasonEnum('reason').notNull(),
    refId: uuid('ref_id'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_score_events_team_created').on(table.teamId, table.createdAt),
  ],
);
