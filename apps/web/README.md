# NexaCorp Round 2 — Front End (`@nexacorp/web`)

Vue 3 + TypeScript (strict) + Vite + Pinia + Vue Router front end for the 45-minute 2-player co-op cyber-investigation mission.

## Environment Variables

Create `apps/web/.env` (or pass at build/runtime):

```bash
VITE_API_URL=http://localhost:3000
VITE_TURNSTILE_SITE_KEY=your-turnstile-site-key
```

> In local Vite dev (`npm run dev`), `/api` is also proxied to `http://localhost:3000` by default if `VITE_API_URL` is omitted.

## Exact Commands

```bash
# Development server (http://localhost:5173)
npm --workspace=@nexacorp/web run dev

# Strict TypeScript check
npm --workspace=@nexacorp/web run typecheck

# Unit & security-lint tests (Vitest)
npm --workspace=@nexacorp/web run test

# Production build + SRI integrity injection
npm --workspace=@nexacorp/web run build

# Enforce <= 150 kB gzipped initial JS bundle budget
npm --workspace=@nexacorp/web run check:budget

# Preview production build
npm --workspace=@nexacorp/web run preview

# Playwright E2E smoke tests (requires running backend + seeded rehearsal mission)
npx --workspace=@nexacorp/web playwright test
```
