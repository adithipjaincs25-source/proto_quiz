import { sql } from 'drizzle-orm';
import {
  bigint,
  check,
  index,
  integer,
  pgTable,
  primaryKey,
  serial,
  text,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

export const quizTeams = pgTable('quiz_teams', {
  id: text('id').primaryKey(),
  passwordHash: text('password_hash').notNull(),
  teamName: text('team_name'),
  memberOne: text('member_one'),
  memberTwo: text('member_two'),
  startedAt: bigint('started_at', { mode: 'number' }),
  submittedAt: bigint('submitted_at', { mode: 'number' }),
  submitReason: text('submit_reason'),
  score: integer('score'),
  totalTimeMs: bigint('total_time_ms', { mode: 'number' }),
});

export const quizAnswers = pgTable(
  'quiz_answers',
  {
    teamId: text('team_id')
      .notNull()
      .references(() => quizTeams.id, { onDelete: 'cascade' }),
    questionId: integer('question_id').notNull(),
    answer: text('answer'),
    usedMs: integer('used_ms').notNull().default(0),
  },
  (table) => [primaryKey({ columns: [table.teamId, table.questionId] })],
);

export const quizQuestionClock = pgTable('quiz_question_clock', {
  teamId: text('team_id')
    .primaryKey()
    .references(() => quizTeams.id, { onDelete: 'cascade' }),
  questionId: integer('question_id'),
  heartbeatAt: bigint('heartbeat_at', { mode: 'number' }),
});

export const quizViolations = pgTable(
  'quiz_violations',
  {
    id: serial('id').primaryKey(),
    teamId: text('team_id')
      .notNull()
      .references(() => quizTeams.id, { onDelete: 'cascade' }),
    kind: text('kind').notNull(),
    occurredAt: bigint('occurred_at', { mode: 'number' }).notNull(),
    details: text('details'),
  },
  (table) => [index('quiz_violations_team').on(table.teamId, table.occurredAt)],
);

export const quizConfig = pgTable('quiz_config', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
});

export const quizSessions = pgTable(
  'quiz_sessions',
  {
    id: serial('id').primaryKey(),
    role: text('role').notNull(),
    principalId: text('principal_id').notNull(),
    tokenHash: text('token_hash').notNull().unique(),
    createdAt: bigint('created_at', { mode: 'number' }).notNull(),
    expiresAt: bigint('expires_at', { mode: 'number' }).notNull(),
  },
  (table) => [
    check('quiz_sessions_role_check', sql`${table.role} IN ('admin', 'player')`),
    index('quiz_sessions_principal').on(table.role, table.principalId),
    uniqueIndex('quiz_sessions_one_active_player')
      .on(table.principalId)
      .where(sql`${table.role} = 'player'`),
  ],
);
