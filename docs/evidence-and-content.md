# Evidence & Content

## Participant Evidence Delivery

- `GET /stages/:position/evidence`:
  - Verifies via `team_stage_state` that the caller's team has that stage `open` or `solved` (otherwise returns `403 STAGE_LOCKED`).
  - Filters `evidence_items` by `role_visibility` (`both`, `agent1`, `agent2`) against the caller's `agent_role`.
  - Reads published stage evidence from Redis (`evidence:{missionId}:v{contentVersion}:stage:{position}`), sets `ETag` and `Cache-Control: private, max-age=30`, and supports `304 Not Modified`.
  - When `missions.variants_enabled = true`, deterministically generates per-team values from `HMAC(ANSWER_HMAC_PEPPER, "${teamId}:${missionId}")` while preserving clock offsets (`+6`, `-2`, `-1`).
- `GET /evidence/files/:id?exp=&sig=`:
  - Verifies 5-minute HMAC-SHA256 signatures (`ASSET_SIGNING_SECRET`) bound to `request.team.teamId` with constant-time comparison.

## Organizer Content Editor & Versioning

- **Optimistic Concurrency**: `PATCH /admin/evidence/:id` requires `If-Match: <version>` and returns `409 VERSION_CONFLICT` on mismatch.
- **Zero Plaintext Answers**: `PUT /admin/stages/:stageId/answer-fields`, `POST /admin/answer-fields/:id/variants`, and `PUT /admin/missions/:id/exit-code` normalize and HMAC inputs immediately with `ANSWER_HMAC_PEPPER`. Plaintext answers are never persisted or returned.
- **Publish & Rollback**: `POST /admin/content/publish` atomically publishes drafts, snapshots content into `content_snapshots`, bumps `content_version`, and invalidates Redis caches; `POST /admin/content/rollback/:version` restores a prior snapshot.

## Seeding

Run `npm run seed:mission` to seed the 5-stage **NexaCorp Round 2 Co-op Mission** (exit code `FAKE_EXIT_00`) and the 1-stage **NexaCorp Warm-Up Tutorial**.
