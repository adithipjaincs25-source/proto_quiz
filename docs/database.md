# Database & Migrations

PostgreSQL 16 with Drizzle ORM and versioned SQL migrations in `apps/api/src/db/migrations/`.

## Tables

- **Auth**: `users` (`citext` unique email, Argon2id hash, TOTP secret, role enum), `sessions` (session families + refresh rotation).
- **Teams**: `teams`, `team_members` (`UNIQUE(team_id, agent_role)` + trigger enforcing max 2 members).
- **Mission & Content**: `missions`, `stages` (positions 1..5), `evidence_items`, `answer_fields` (`answer_hmac text[]`), `hints` (levels 1..3).
- **Gameplay**: `team_stage_state`, `submissions` (append-only, idempotency key), `hint_usage`, `score_events` (append-only).
- **Collaboration**: `team_notes`, `board_items`, `team_messages`, `findings`, `announcements`.
- **Security & AI**: `audit_log` (append-only, hash-chained), `security_flags`, `ai_usage`.

## Append-Only & Least-Privilege Guarantees

- `submissions`, `score_events`, and `audit_log` have `BEFORE UPDATE OR DELETE` triggers (`prevent_append_only_mutation()`) that raise SQLSTATE `42501`.
- Migration `0001_triggers_and_roles.sql` provisions the `nexacorp_app` role with no DDL privileges and without `UPDATE`/`DELETE` on append-only tables.
