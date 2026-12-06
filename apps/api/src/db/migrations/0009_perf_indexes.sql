-- Hot-path composite indexes for 500-user launch, progress, and leaderboard queries
CREATE INDEX IF NOT EXISTS idx_team_stage_state_stage_status
  ON "team_stage_state" ("stage_id", "status");--> statement-breakpoint

CREATE INDEX IF NOT EXISTS idx_evidence_stage_pub_pos
  ON "evidence_items" ("stage_id", "position")
  WHERE "status" = 'published';--> statement-breakpoint

CREATE INDEX IF NOT EXISTS idx_teams_active_score
  ON "teams" ("final_score" DESC)
  WHERE "status" <> 'disqualified';
