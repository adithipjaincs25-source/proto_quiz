CREATE TABLE IF NOT EXISTS "quiz_teams" (
  "id" text PRIMARY KEY NOT NULL,
  "password_hash" text NOT NULL,
  "team_name" text,
  "member_one" text,
  "member_two" text,
  "started_at" bigint,
  "submitted_at" bigint,
  "submit_reason" text,
  "score" integer,
  "total_time_ms" bigint
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "quiz_answers" (
  "team_id" text NOT NULL REFERENCES "quiz_teams"("id") ON DELETE CASCADE,
  "question_id" integer NOT NULL,
  "answer" text,
  "used_ms" integer DEFAULT 0 NOT NULL,
  CONSTRAINT "quiz_answers_team_id_question_id_pk" PRIMARY KEY("team_id","question_id")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "quiz_question_clock" (
  "team_id" text PRIMARY KEY NOT NULL REFERENCES "quiz_teams"("id") ON DELETE CASCADE,
  "question_id" integer,
  "heartbeat_at" bigint
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "quiz_violations" (
  "id" serial PRIMARY KEY NOT NULL,
  "team_id" text NOT NULL REFERENCES "quiz_teams"("id") ON DELETE CASCADE,
  "kind" text NOT NULL,
  "occurred_at" bigint NOT NULL,
  "details" text
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "quiz_config" (
  "key" text PRIMARY KEY NOT NULL,
  "value" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "quiz_sessions" (
  "id" serial PRIMARY KEY NOT NULL,
  "role" text NOT NULL CHECK ("role" IN ('admin', 'player')),
  "principal_id" text NOT NULL,
  "token_hash" text NOT NULL UNIQUE,
  "created_at" bigint NOT NULL,
  "expires_at" bigint NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "quiz_sessions_principal" ON "quiz_sessions" ("role", "principal_id");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "quiz_sessions_one_active_player" ON "quiz_sessions" ("principal_id") WHERE ("role" = 'player');
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "quiz_violations_team" ON "quiz_violations" ("team_id", "occurred_at");
--> statement-breakpoint
INSERT INTO "quiz_config" ("key", "value") VALUES ('quiz_open', 'false') ON CONFLICT ("key") DO NOTHING;
