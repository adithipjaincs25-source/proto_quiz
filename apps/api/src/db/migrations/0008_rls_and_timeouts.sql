-- Defense-in-depth Row-Level Security on team-scoped tables
ALTER TABLE "team_stage_state" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "submissions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "hint_usage" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "score_events" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "team_notes" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "team_note_versions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "board_items" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "team_messages" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "findings" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "team_timelines" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "team_suspects" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint

CREATE POLICY rls_team_stage_state ON "team_stage_state"
  USING (current_setting('app.bypass_rls', true) = 'true' OR team_id::text = current_setting('app.team_id', true));--> statement-breakpoint
CREATE POLICY rls_submissions ON "submissions"
  USING (current_setting('app.bypass_rls', true) = 'true' OR team_id::text = current_setting('app.team_id', true));--> statement-breakpoint
CREATE POLICY rls_hint_usage ON "hint_usage"
  USING (current_setting('app.bypass_rls', true) = 'true' OR team_id::text = current_setting('app.team_id', true));--> statement-breakpoint
CREATE POLICY rls_score_events ON "score_events"
  USING (current_setting('app.bypass_rls', true) = 'true' OR team_id::text = current_setting('app.team_id', true));--> statement-breakpoint
CREATE POLICY rls_team_notes ON "team_notes"
  USING (current_setting('app.bypass_rls', true) = 'true' OR team_id::text = current_setting('app.team_id', true));--> statement-breakpoint
CREATE POLICY rls_team_note_versions ON "team_note_versions"
  USING (current_setting('app.bypass_rls', true) = 'true' OR team_id::text = current_setting('app.team_id', true));--> statement-breakpoint
CREATE POLICY rls_board_items ON "board_items"
  USING (current_setting('app.bypass_rls', true) = 'true' OR team_id::text = current_setting('app.team_id', true));--> statement-breakpoint
CREATE POLICY rls_team_messages ON "team_messages"
  USING (current_setting('app.bypass_rls', true) = 'true' OR team_id::text = current_setting('app.team_id', true));--> statement-breakpoint
CREATE POLICY rls_findings ON "findings"
  USING (current_setting('app.bypass_rls', true) = 'true' OR team_id::text = current_setting('app.team_id', true));--> statement-breakpoint
CREATE POLICY rls_team_timelines ON "team_timelines"
  USING (current_setting('app.bypass_rls', true) = 'true' OR team_id::text = current_setting('app.team_id', true));--> statement-breakpoint
CREATE POLICY rls_team_suspects ON "team_suspects"
  USING (current_setting('app.bypass_rls', true) = 'true' OR team_id::text = current_setting('app.team_id', true));--> statement-breakpoint

-- Statement and idle-in-transaction timeouts for the least-privilege app role
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'nexacorp_app') THEN
    ALTER ROLE nexacorp_app SET statement_timeout = '10s';
    ALTER ROLE nexacorp_app SET idle_in_transaction_session_timeout = '15s';
  END IF;
EXCEPTION
  WHEN insufficient_privilege THEN
    RAISE NOTICE 'Skipping role timeout settings due to insufficient privileges';
END;
$$;
