# NexaCorp Round 2 Co-op Mission — Backend Docs

Backend documentation for the live-hosted 45-minute cyber-investigation game (2-player teams: Agent 1 technical, Agent 2 digital; 5 stages + final exit code; up to 500 concurrent students).

## Quick Start

1. Copy `.env.example` to `.env` and fill in strong random secrets (`openssl rand -hex 32` / `openssl rand -base64 32`).
2. Start PostgreSQL & Redis (e.g. `docker compose up -d postgres redis`).
3. Install dependencies and run migrations + admin seed:

```bash
npm install
npm run migrate
npm run seed:admin
npm run dev
```

## Health & API Contract

- `GET /healthz`: Liveness probe (no external dependencies).
- `GET /readyz`: Readiness probe (checks PostgreSQL and Redis; returns `503` if either is down).
- `GET /docs-api`: Interactive OpenAPI 3.1 Swagger UI (enabled only when `NODE_ENV !== 'production'`).
