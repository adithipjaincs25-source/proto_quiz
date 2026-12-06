# Getting Started (5 Minutes)

## Prerequisites
- Node.js 20+
- Docker (for PostgreSQL 16 + Redis 7)

## Local Setup

```bash
cp .env.example .env
docker compose up -d postgres redis
npm install
npm run migrate
npm run seed:admin
npm run seed:mission
npm run dev
```

::: tip Health & OpenAPI
- Liveness: `GET http://localhost:3000/healthz`
- Readiness: `GET http://localhost:3000/readyz`
- Swagger UI (non-prod only): `http://localhost:3000/docs-api`
:::
