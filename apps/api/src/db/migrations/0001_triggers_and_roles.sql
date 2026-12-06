-- Append-only enforcement for submissions, score_events, audit_log
CREATE OR REPLACE FUNCTION prevent_append_only_mutation()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'Table % is append-only: % operations are forbidden', TG_TABLE_NAME, TG_OP
    USING ERRCODE = '42501';
END;
$$ LANGUAGE plpgsql;--> statement-breakpoint

CREATE TRIGGER trg_submissions_append_only
  BEFORE UPDATE OR DELETE ON "submissions"
  FOR EACH ROW EXECUTE FUNCTION prevent_append_only_mutation();--> statement-breakpoint

CREATE TRIGGER trg_score_events_append_only
  BEFORE UPDATE OR DELETE ON "score_events"
  FOR EACH ROW EXECUTE FUNCTION prevent_append_only_mutation();--> statement-breakpoint

CREATE TRIGGER trg_audit_log_append_only
  BEFORE UPDATE OR DELETE ON "audit_log"
  FOR EACH ROW EXECUTE FUNCTION prevent_append_only_mutation();--> statement-breakpoint

-- Hard cap of 2 members per team (defense-in-depth alongside UNIQUE(team_id, agent_role))
CREATE OR REPLACE FUNCTION enforce_max_two_team_members()
RETURNS TRIGGER AS $$
DECLARE
  member_count integer;
BEGIN
  SELECT COUNT(*) INTO member_count FROM "team_members" WHERE "team_id" = NEW."team_id";
  IF member_count >= 2 THEN
    RAISE EXCEPTION 'Team % already has the maximum of 2 members', NEW."team_id"
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;--> statement-breakpoint

CREATE TRIGGER trg_team_members_max_two
  BEFORE INSERT ON "team_members"
  FOR EACH ROW EXECUTE FUNCTION enforce_max_two_team_members();--> statement-breakpoint

-- Automatic updated_at maintenance on mutable tables
CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW."updated_at" = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;--> statement-breakpoint

CREATE TRIGGER trg_users_updated_at BEFORE UPDATE ON "users" FOR EACH ROW EXECUTE FUNCTION set_updated_at();--> statement-breakpoint
CREATE TRIGGER trg_teams_updated_at BEFORE UPDATE ON "teams" FOR EACH ROW EXECUTE FUNCTION set_updated_at();--> statement-breakpoint
CREATE TRIGGER trg_missions_updated_at BEFORE UPDATE ON "missions" FOR EACH ROW EXECUTE FUNCTION set_updated_at();--> statement-breakpoint
CREATE TRIGGER trg_stages_updated_at BEFORE UPDATE ON "stages" FOR EACH ROW EXECUTE FUNCTION set_updated_at();--> statement-breakpoint
CREATE TRIGGER trg_evidence_items_updated_at BEFORE UPDATE ON "evidence_items" FOR EACH ROW EXECUTE FUNCTION set_updated_at();--> statement-breakpoint
CREATE TRIGGER trg_answer_fields_updated_at BEFORE UPDATE ON "answer_fields" FOR EACH ROW EXECUTE FUNCTION set_updated_at();--> statement-breakpoint
CREATE TRIGGER trg_hints_updated_at BEFORE UPDATE ON "hints" FOR EACH ROW EXECUTE FUNCTION set_updated_at();--> statement-breakpoint
CREATE TRIGGER trg_team_stage_state_updated_at BEFORE UPDATE ON "team_stage_state" FOR EACH ROW EXECUTE FUNCTION set_updated_at();--> statement-breakpoint
CREATE TRIGGER trg_team_notes_updated_at BEFORE UPDATE ON "team_notes" FOR EACH ROW EXECUTE FUNCTION set_updated_at();--> statement-breakpoint
CREATE TRIGGER trg_board_items_updated_at BEFORE UPDATE ON "board_items" FOR EACH ROW EXECUTE FUNCTION set_updated_at();--> statement-breakpoint

-- Least-privilege application role (no DDL: cannot CREATE/ALTER/DROP; cannot UPDATE/DELETE append-only tables)
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'nexacorp_app') THEN
    CREATE ROLE nexacorp_app NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT;
  END IF;

  REVOKE ALL ON SCHEMA public FROM nexacorp_app;
  GRANT USAGE ON SCHEMA public TO nexacorp_app;

  REVOKE ALL ON ALL TABLES IN SCHEMA public FROM nexacorp_app;
  GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO nexacorp_app;
  REVOKE UPDATE, DELETE ON TABLE "submissions", "score_events", "audit_log" FROM nexacorp_app;

  GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO nexacorp_app;
EXCEPTION
  WHEN insufficient_privilege THEN
    RAISE NOTICE 'Skipping nexacorp_app role creation due to insufficient privileges';
END;
$$;
