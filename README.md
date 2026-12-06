# Protocol Quiz Portal & NexaCorp Round 2 Co-op Mission

A unified two-round college event platform combining:
- **Round 1 — Protocol Quiz Portal**: A 10-question proctored quiz with per-question 2-minute locks, a 20-minute overall timer, cheat sheet, admin control room, and CSV export (`/` -> `/login.html`, `/quiz.html`, `/admin.html`, `/api/*`).
- **Round 2 — NexaCorp Co-op Mission**: A 45-minute 2-player cyber-investigation game with 5 stages + exit code, team lobby, real-time collaboration, evidence board, AI coach, and admin analytics (`/r2/*`, `/api/r2/*`).

---

## Project Structure

```text
.
├── server.js               # Unified HTTP server (Express R1 + Fastify R2 at /api/r2 + Vue SPA at /r2)
├── db.js                   # R1 DB adapter (PostgreSQL unified DB, or SQLite/Turso fallback)
├── loadtest.js             # R1 50-team load test
├── public/                 # R1 static HTML/CSS/JS (login.html, quiz.html, admin.html)
├── data/                   # R1 questions.json
├── apps/
│   ├── api/                # R2 Fastify + TypeScript + Drizzle ORM API & unified DB migrations
│   └── web/                # R2 Vue 3 + Vite + Pinia SPA (built to apps/web/dist, served at /r2)
├── docs/                   # VitePress documentation site
├── seed/                   # R2 mission seed data
├── load/                   # R2 load & event simulation scripts
├── docker-compose.yml      # Local PostgreSQL 16 & Redis 7 services
├── Dockerfile              # Container build
└── .env.example            # Combined environment variable template
```

---

## Prerequisites

- **Node.js** `>= 22` and **npm**
- **PostgreSQL 16** (unified database for both Round 1 `quiz_*` tables and Round 2 tables)
- **Redis 7** (required for Round 2 sessions, rate limiting, and realtime pub/sub)

---

## Setup & Environment Variables

1. Copy `.env.example` to `.env` and fill in strong secrets:

   ```bash
   cp .env.example .env
   ```

   Key variables to set in `.env`:
   - `PORT` (default `3000`)
   - **Round 1**: `ADMIN_USER`, `ADMIN_PASSWORD` (min 8 chars), `SESSION_SECRET` (min 32 chars)
   - **Round 2 & Unified DB**: `DATABASE_URL`, `REDIS_URL`, `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `COOKIE_SECRET`, `ANSWER_HMAC_PEPPER`, `ASSET_SIGNING_SECRET`, `FIELD_ENCRYPTION_KEY` (base64 32 bytes), `CORS_ORIGINS`, `ADMIN_BOOTSTRAP_EMAIL`, `ADMIN_BOOTSTRAP_PASSWORD`, `EVENT_REGISTRATION_CODE`

2. Install dependencies:

   ```bash
   npm install
   ```

3. Start PostgreSQL & Redis (or use Docker):

   ```bash
   docker compose up -d postgres redis
   ```

4. Apply unified database migrations and seed Round 2 data:

   ```bash
   npm run migrate
   npm run seed:admin
   npm run seed:mission
   ```

---

## Build & Run

1. Build Round 2 API and Web SPA:

   ```bash
   npm run build
   ```

2. Start the unified server:

   ```bash
   npm start
   ```

   - **Round 1 Portal**: `http://localhost:3000/` (`/login.html`, `/quiz.html`, `/admin.html`)
   - **Round 2 Portal**: `http://localhost:3000/r2/` (`/r2/lobby`, `/r2/login`, `/r2/admin`, `/r2/leaderboard`)
   - **Round 2 Health**: `http://localhost:3000/api/r2/healthz` and `/api/r2/readyz`

### Development Mode

- Unified server watch: `npm run dev`
- Round 2 API hot-reload: `npm run dev:r2-api`
- Round 2 Web Vite dev server (port `5173`): `npm run dev:r2-web`
- Documentation site: `npm run docs:dev`

---

## Verification & Testing

```bash
npm run typecheck      # Typecheck R2 API & Web
npm run build          # Build R2 API & Web (with SRI hashes)
npm test               # Run R2 API & Web Vitest suites (pass DATABASE_URL & REDIS_URL)
npm run loadtest       # Run R1 50-team load test against isolated SQLite DB
```
