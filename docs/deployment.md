# Deployment

## Single Multi-Stage Dockerfile
The root [Dockerfile](file:///Users/avishjain/avishjain9-repos/kavyadeep/Dockerfile) builds TypeScript, prunes devDependencies, runs as non-root `nexacorp`, sets `--max-old-space-size=384`, and health-checks `/healthz`.

## Render / Managed Postgres & Redis
- Blueprint: [render.yaml](file:///Users/avishjain/avishjain9-repos/kavyadeep/render.yaml) (`preDeployCommand: npm run migrate`, `healthCheckPath: /healthz`).
- **PostgreSQL (Supabase / Neon)**: Use the **pooled** connection string (`DATABASE_URL`). `pg.Pool` is capped at 20 connections per instance with `statement_timeout = 10s`.
- **Redis (Upstash)**: Use TLS `rediss://` URL for `REDIS_URL`.
- **Zero-Downtime Deploys**: Migrations run before traffic shifts; `SIGTERM` sends SSE `reconnect`, drains in-flight requests, and closes pools cleanly.

## Backup & Restore
Take a logical snapshot before the event (`pg_dump --format=custom "$DATABASE_URL" > pre_event.dump`) and restore with `pg_restore --clean --if-exists`.
