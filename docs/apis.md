# API Reference

The full machine-readable OpenAPI 3.1 contract is generated from Zod schemas at `/openapi.json` (and served interactively at `/docs-api` when `NODE_ENV !== 'production'`).

## Route Groups

- **Health & Metrics**: `GET /healthz`, `GET /readyz`, `GET /metrics` (`x-metrics-token`)
- **Auth & 2FA**: `GET /auth/csrf`, `POST /auth/register`, `POST /auth/login`, `POST /auth/2fa/login`, `POST /auth/refresh`, `POST /auth/logout`, `POST /auth/logout-all`, `POST /auth/change-password`, `POST /auth/2fa/enroll`, `POST /auth/2fa/verify`, `GET /me`
- **Teams & Lobby**: `POST /teams`, `POST /teams/join`, `POST /teams/leave`, `PATCH /teams/me`, `POST /teams/me/swap-roles`, `POST /teams/me/ready`, `GET /teams/me`
- **Mission Engine**: `GET /time`, `GET /mission/public`, `GET /me/progress`, `POST /admin/missions`, `PATCH /admin/missions/:id`, `PUT /admin/missions/:id/stages`, `POST /admin/missions/:id/transition`, `POST /admin/mission/lockdown`, `POST /admin/missions/:id/clone`, `POST /admin/missions/:id/reset-rehearsal`
- **Evidence & Content**: `GET /stages/:position/evidence`, `GET /evidence/files/:id`, `POST/PATCH/DELETE /admin/.../evidence`, `PUT /admin/stages/:stageId/answer-fields`, `POST /admin/content/publish`, `POST /admin/content/rollback/:version`
- **Realtime & Collab**: `GET /events`, `GET /events/poll`, `GET /team/presence`, `GET/PUT /team/notes`, `CRUD /team/board`, `POST/GET /team/findings`, `POST/GET /team/chat`, `GET/PUT /team/timeline`, `GET/PUT /team/suspects`, `POST /admin/announcements`, `GET /announcements`, `GET /feed/public`
- **Analytics & AI**: `GET /leaderboard`, `GET /spectator/leaderboard`, `GET /admin/progress`, `GET /admin/submissions`, `GET /admin/analytics`, `GET /admin/export/results.csv`, `results.xlsx`, `shortlist`, `GET /admin/audit`, `GET /admin/audit/verify`, `GET /me/achievements`, `GET /me/certificate.pdf`, `GET /public/case-walkthrough`, `POST /ai/coach`
