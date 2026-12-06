import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import {
  answerMatchTypeEnum,
  contentStatusEnum,
  evidenceKindEnum,
  integrityBadgeEnum,
  missionStatusEnum,
  roleVisibilityEnum,
} from './enums.js';

export const missions = pgTable(
  'missions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    name: text('name').notNull(),
    status: missionStatusEnum('status').notNull().default('draft'),
    scheduledStart: timestamp('scheduled_start', { withTimezone: true }),
    startedAt: timestamp('started_at', { withTimezone: true }),
    endsAt: timestamp('ends_at', { withTimezone: true }),
    pausedAt: timestamp('paused_at', { withTimezone: true }),
    totalPausedSeconds: integer('total_paused_seconds').notNull().default(0),
    durationSeconds: integer('duration_seconds').notNull().default(2700),
    everWentLive: boolean('ever_went_live').notNull().default(false),
    lockdown: boolean('lockdown').notNull().default(false),
    resultsRevealed: boolean('results_revealed').notNull().default(false),
    liveBoardEnabled: boolean('live_board_enabled').notNull().default(false),
    writeupPublic: boolean('writeup_public').notNull().default(false),
    liveFeedEnabled: boolean('live_feed_enabled').notNull().default(true),
    contentVersion: integer('content_version').notNull().default(1),
    variantsEnabled: boolean('variants_enabled').notNull().default(false),
    exitCodeHmac: text('exit_code_hmac'),
    version: integer('version').notNull().default(1),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_missions_status').on(table.status),
    check('chk_missions_duration_positive', sql`${table.durationSeconds} > 0`),
  ],
);

export const stages = pgTable(
  'stages',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    missionId: uuid('mission_id')
      .notNull()
      .references(() => missions.id, { onDelete: 'cascade' }),
    position: integer('position').notNull(),
    title: text('title').notNull(),
    objective: text('objective').notNull(),
    points: integer('points').notNull(),
    timeBudgetSeconds: integer('time_budget_seconds').notNull(),
    unlockRequiresPrevious: boolean('unlock_requires_previous').notNull().default(true),
    version: integer('version').notNull().default(1),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique('uq_stages_mission_position').on(table.missionId, table.position),
    check('chk_stages_position_range', sql`${table.position} BETWEEN 1 AND 5`),
    check('chk_stages_points_non_neg', sql`${table.points} >= 0`),
    check('chk_stages_time_budget_pos', sql`${table.timeBudgetSeconds} > 0`),
  ],
);

export const evidenceItems = pgTable(
  'evidence_items',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    stageId: uuid('stage_id')
      .notNull()
      .references(() => stages.id, { onDelete: 'cascade' }),
    kind: evidenceKindEnum('kind').notNull(),
    title: text('title').notNull(),
    body: jsonb('body').notNull(),
    roleVisibility: roleVisibilityEnum('role_visibility').notNull().default('both'),
    integrity: integrityBadgeEnum('integrity').notNull().default('none'),
    clockNotice: text('clock_notice'),
    position: integer('position').notNull(),
    version: integer('version').notNull().default(1),
    status: contentStatusEnum('status').notNull().default('draft'),
    seedVariantKey: text('seed_variant_key'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_evidence_stage_status_pos').on(table.stageId, table.status, table.position),
    check('chk_evidence_position_non_neg', sql`${table.position} >= 0`),
  ],
);

export const answerFields = pgTable(
  'answer_fields',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    stageId: uuid('stage_id')
      .notNull()
      .references(() => stages.id, { onDelete: 'cascade' }),
    key: text('key').notNull(),
    label: text('label').notNull(),
    points: integer('points').notNull(),
    matchType: answerMatchTypeEnum('match_type').notNull().default('exact'),
    answerHmac: text('answer_hmac').array().notNull(),
    position: integer('position').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique('uq_answer_fields_stage_key').on(table.stageId, table.key),
    index('idx_answer_fields_stage_pos').on(table.stageId, table.position),
    check('chk_answer_fields_points_non_neg', sql`${table.points} >= 0`),
    check('chk_answer_fields_position_non_neg', sql`${table.position} >= 0`),
  ],
);

export const hints = pgTable(
  'hints',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    stageId: uuid('stage_id')
      .notNull()
      .references(() => stages.id, { onDelete: 'cascade' }),
    level: integer('level').notNull(),
    text: text('text').notNull(),
    costPoints: integer('cost_points').notNull(),
    cooldownSeconds: integer('cooldown_seconds').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique('uq_hints_stage_level').on(table.stageId, table.level),
    check('chk_hints_level_range', sql`${table.level} BETWEEN 1 AND 3`),
    check('chk_hints_cost_non_neg', sql`${table.costPoints} >= 0`),
    check('chk_hints_cooldown_non_neg', sql`${table.cooldownSeconds} >= 0`),
  ],
);

export const contentSnapshots = pgTable(
  'content_snapshots',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    missionId: uuid('mission_id')
      .notNull()
      .references(() => missions.id, { onDelete: 'cascade' }),
    version: integer('version').notNull(),
    snapshot: jsonb('snapshot').notNull(),
    publishedBy: uuid('published_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    unique('uq_content_snapshots_mission_version').on(table.missionId, table.version),
  ],
);
