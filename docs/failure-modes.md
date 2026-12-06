# Dependency Failure Modes & Recovery

This document defines and verifies how the NexaCorp Round 2 API behaves when Redis, PostgreSQL, or an API container fails mid-event.

## 1. Redis Unavailable

| Subsystem | Fallback Behavior | Failure Policy |
| --- | --- | --- |
| **Auth / Sessions** | JWT signature & Postgres `sessions` lookup verify validity and revocation. | Fail closed on revoked/unknown sessions |
| **Rate Limiting** | Switches to `BoundedMemoryRateLimiter` (capped at 10,000 keys per instance). | **Fail closed** on auth, submit, hints; **fail open** on read-only evidence |
| **Realtime (SSE)** | Clients automatically switch from `/events` SSE to `/events/poll` with `Last-Event-ID` cursor. | Graceful degradation |
| **Leaderboard** | Served from Postgres `teams.final_score`; `POST /admin/leaderboard/rebuild` repopulates Redis sorted sets on recovery. | Zero double-scoring (`teams` + `team_stage_state` constraints remain authoritative) |

## 2. PostgreSQL Unavailable

- **`GET /readyz`**: Returns `503 Service Unavailable` immediately so load balancers stop routing traffic to affected pods.
- **Write Endpoints**: Fail atomically with `503` + `Retry-After` header; no partial rows are written because all multi-table mutations run inside PostgreSQL `BEGIN ... COMMIT` transactions.
- **Mid-Submit Process Kill (`SIGKILL`)**: PostgreSQL rolls back uncommitted transactions automatically. On client retry with the same `Idempotency-Key`, either the prior committed result is replayed or the transaction executes cleanly once.

## 3. Graceful Shutdown (`SIGTERM`)

1. Stop accepting new HTTP connections (`app.close()`).
2. Flush the asynchronous telemetry/audit write queue.
3. Close SSE streams cleanly so clients reconnect with `Last-Event-ID` and jitter.
4. Drain the PostgreSQL pool and close Redis (`quit()`).

## 4. Container Runtime & Clock Discipline

- All containers run with `TZ=UTC`.
- Host nodes must run NTP/chrony (`chronyc tracking`); clients sync via `GET /time` every 5 minutes and never trust local browser clocks.
- **Node.js Memory Tiers**:
  - **512 MB container**: `NODE_OPTIONS="--max-old-space-size=384"`, `ARGON_CONCURRENCY=2` (38 MiB Argon2 arenas)
  - **1 GB container**: `NODE_OPTIONS="--max-old-space-size=768"`, `ARGON_CONCURRENCY=4` (76 MiB Argon2 arenas)
