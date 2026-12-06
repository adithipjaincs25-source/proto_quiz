# Concurrency & Performance

- **Stateless API**: No in-memory session or game state; all shared state resides in PostgreSQL and Redis.
- **Pooled Connections**: `pg.Pool` is capped (`max: 20`, idle timeout 30s, connect timeout 5s) to prevent connection storms at 500 concurrent users.
- **Optimistic Concurrency**: Mutable shared tables (`teams`, `missions`, `stages`, `evidence_items`, `team_stage_state`, `team_notes`, `board_items`) carry a `version integer` column.
- **DB-Enforced Invariants**: Team member cap (2) and submission idempotency (`UNIQUE(team_id, stage_id, idempotency_key)`) are enforced at the database layer.
- **Graceful Shutdown**: `SIGINT`/`SIGTERM` handlers close Fastify, draining active HTTP/SSE connections and cleanly closing Postgres and Redis pools.

## Race-Condition Example: Parallel Team Joins

When 20 students simultaneously call `POST /teams/join` with the same 6-character invite code for a 1-member team:

1. Each request opens a PostgreSQL transaction.
2. `SELECT ... FROM teams WHERE invite_code = $1 FOR UPDATE` acquires a row-level lock on the team row, serializing concurrent joiners at the database.
3. The first transaction sees 1 member, inserts the 2nd member, and commits.
4. All remaining 19 transactions acquire the lock after commit, see 2 members (backed by `UNIQUE(team_id, agent_role)` and the `trg_team_members_max_two` trigger), and return `409 TEAM_FULL`.

## Why Server-Authoritative Time

- **No Server Countdown Ticking**: The backend stores absolute UTC timestamps (`started_at`, `ends_at`, `paused_at`, `total_paused_seconds`) and never ticks per-second timers in memory.
- **Clock-Offset Sync**: Clients call `GET /time` (or read `X-Server-Time` / `Date` headers) to compute `offset = serverNowMs - Date.now()` and render synchronized countdowns locally.
- **Pause/Resume Math**: Resuming from `paused` adds `(now - paused_at)` to `total_paused_seconds` and shifts `ends_at` forward by that exact delta inside the locked mission row.
- **Advisory-Locked Scheduler**: Multiple API instances can run `MissionScheduler.tick()` concurrently; `pg_try_advisory_xact_lock` guarantees only one instance transitions a scheduled or expired mission.

## 500-User Capacity Math & Caching Strategy

- **Memory Budget**: 500 SSE connections use `< 50 MiB` heap; Node `--max-old-space-size=384` fits comfortably inside a 512 MB–1 GB container.
- **Launch Herd Coalescing**: `SingleFlightCache` (15s L1 TTL) + Redis stage cache (300s + jitter) + `@fastify/compress` (Brotli/gzip) + `ETag`/`304` ensure 500 simultaneous Stage 1 fetches trigger at most 1 DB query per instance.
- **Async Write Queue**: `AsyncWriteQueue` batches non-critical writes (max 200 rows / 500 ms) and flushes on `SIGTERM`.
- **Scaling to 5,000 Users**: Add horizontal API replicas behind a sticky-free L7 proxy (SSE uses Redis pub/sub), place PgBouncer in transaction mode in front of PostgreSQL, and shard Redis pub/sub if needed.



