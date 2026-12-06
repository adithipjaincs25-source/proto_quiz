# Route Security & Schema Inventory

Generated automatically by `npm run audit:routes`. Total routes: **106**.

| Method | Path | Auth | Roles | Zod Validation | Response | Rate Limit |
| --- | --- | --- | --- | --- | --- | --- |
| `POST` | `/admin/ai/anomalies` | `authenticated` | organizer, admin | none | Zod | global |
| `POST` | `/admin/ai/debrief/:teamId` | `authenticated` | organizer, admin | params | Zod | global |
| `GET` | `/admin/analytics` | `authenticated` | organizer, admin, judge | none | Zod | global |
| `POST` | `/admin/announcements` | `authenticated` | organizer, admin | body | Zod | global |
| `POST` | `/admin/answer-fields/:id/variants` | `authenticated` | organizer, admin | body+params | Zod | global |
| `GET` | `/admin/audit` | `authenticated` | organizer, admin, judge | query | Zod | global |
| `GET` | `/admin/audit/verify` | `authenticated` | organizer, admin | none | Zod | global |
| `POST` | `/admin/content/publish` | `authenticated` | organizer, admin | body | Zod | global |
| `POST` | `/admin/content/rollback/:version` | `authenticated` | organizer, admin | body+params | Zod | global |
| `DELETE` | `/admin/evidence/:id` | `authenticated` | organizer, admin | params | Zod | global |
| `PATCH` | `/admin/evidence/:id` | `authenticated` | organizer, admin | body+params | Zod | global |
| `GET` | `/admin/export/results.csv` | `authenticated` | organizer, admin, judge | none | rawStream | global |
| `GET` | `/admin/export/results.xlsx` | `authenticated` | organizer, admin, judge | none | rawStream | global |
| `GET` | `/admin/export/shortlist` | `authenticated` | organizer, admin, judge | query | Zod | global |
| `GET` | `/admin/flags` | `authenticated` | organizer, admin, judge | query | Zod | global |
| `POST` | `/admin/flags/:id/review` | `authenticated` | organizer, admin | body+params | Zod | global |
| `POST` | `/admin/import/teams` | `authenticated` | organizer, admin | body+query | Zod | global |
| `POST` | `/admin/import/users` | `authenticated` | organizer, admin | body+query | Zod | global |
| `POST` | `/admin/leaderboard/rebuild` | `authenticated` | organizer, admin | none | Zod | global |
| `POST` | `/admin/leaderboard/spectator-token` | `authenticated` | organizer, admin | none | Zod | global |
| `POST` | `/admin/mission/live-feed` | `authenticated` | organizer, admin | body | Zod | global |
| `POST` | `/admin/mission/lockdown` | `authenticated` | organizer, admin | body | Zod | global |
| `POST` | `/admin/mission/results-reveal` | `authenticated` | organizer, admin | body | Zod | global |
| `POST` | `/admin/missions` | `authenticated` | organizer, admin | body | Zod | global |
| `PATCH` | `/admin/missions/:id` | `authenticated` | organizer, admin | body+params | Zod | global |
| `POST` | `/admin/missions/:id/clone` | `authenticated` | organizer, admin | params | Zod | global |
| `PUT` | `/admin/missions/:id/exit-code` | `authenticated` | organizer, admin | body+params | Zod | global |
| `POST` | `/admin/missions/:id/reset-rehearsal` | `authenticated` | organizer, admin | body+params | Zod | global |
| `PUT` | `/admin/missions/:id/stages` | `authenticated` | organizer, admin | body+params | Zod | global |
| `POST` | `/admin/missions/:id/teams/:teamId/start` | `authenticated` | organizer, admin | params | Zod | global |
| `POST` | `/admin/missions/:id/transition` | `authenticated` | organizer, admin | body+params | Zod | global |
| `POST` | `/admin/missions/:missionId/stages/:stageId/evidence` | `authenticated` | organizer, admin | body+params | Zod | global |
| `POST` | `/admin/missions/:missionId/stages/:stageId/evidence/reorder` | `authenticated` | organizer, admin | body+params | Zod | global |
| `GET` | `/admin/progress` | `authenticated` | organizer, admin, judge | query | Zod | global |
| `PUT` | `/admin/stages/:stageId/answer-fields` | `authenticated` | organizer, admin | body+params | Zod | global |
| `PUT` | `/admin/stages/:stageId/hints` | `authenticated` | organizer, admin | body+params | Zod | global |
| `GET` | `/admin/submissions` | `authenticated` | organizer, admin, judge | query | Zod | global |
| `GET` | `/admin/teams` | `authenticated` | organizer, admin, judge | query | Zod | global |
| `GET` | `/admin/teams/:id` | `authenticated` | organizer, admin, judge | params | Zod | global |
| `POST` | `/admin/teams/:id/disband` | `authenticated` | organizer, admin | params | Zod | global |
| `POST` | `/admin/teams/:id/disqualify` | `authenticated` | organizer, admin | body+params | Zod | global |
| `POST` | `/admin/teams/:id/force-ready` | `authenticated` | organizer, admin | params | Zod | global |
| `POST` | `/admin/teams/:id/merge-into/:otherId` | `authenticated` | organizer, admin | params | Zod | global |
| `POST` | `/admin/teams/:id/move-member` | `authenticated` | organizer, admin | body+params | Zod | global |
| `POST` | `/admin/teams/:id/reinstate` | `authenticated` | organizer, admin | params | Zod | global |
| `GET` | `/admin/teams/:id/replay` | `authenticated` | organizer, admin, judge | params | Zod | global |
| `GET` | `/admin/users` | `authenticated` | organizer, admin, judge | query | Zod | global |
| `DELETE` | `/admin/users/:id` | `authenticated` | organizer, admin | params | Zod | global |
| `PATCH` | `/admin/users/:id` | `authenticated` | organizer, admin | body+params | Zod | global |
| `POST` | `/admin/users/:id/reset-password` | `authenticated` | organizer, admin | params | Zod | global |
| `POST` | `/admin/users/:id/revoke-sessions` | `authenticated` | organizer, admin | params | Zod | global |
| `POST` | `/ai/coach` | `authenticated` | participant | body | Zod | global |
| `GET` | `/announcements` | `authenticated` | any | none | Zod | global |
| `POST` | `/auth/2fa/enroll` | `authenticated` | any | none | Zod | global |
| `POST` | `/auth/2fa/login` | `public` | public | body | Zod | 15/1 minute |
| `POST` | `/auth/2fa/verify` | `authenticated` | any | body | Zod | global |
| `POST` | `/auth/change-password` | `authenticated` | any | body | Zod | global |
| `GET` | `/auth/csrf` | `public` | public | none | Zod | global |
| `POST` | `/auth/login` | `public` | public | body | Zod | 600/1 minute |
| `POST` | `/auth/logout` | `authenticated` | any | none | Zod | global |
| `POST` | `/auth/logout-all` | `authenticated` | any | none | Zod | global |
| `POST` | `/auth/refresh` | `public` | public | none | Zod | 60/1 minute |
| `POST` | `/auth/register` | `public` | public | body | Zod | 15/1 minute |
| `GET` | `/events` | `authenticated` | any | none | rawStream | global |
| `GET` | `/events/poll` | `authenticated` | any | query | Zod | global |
| `GET` | `/evidence/files/:id` | `authenticated` | participant | params+query | rawStream | global |
| `GET` | `/feed/public` | `public` | public | none | Zod | global |
| `GET` | `/healthz` | `public` | public | none | Zod | global |
| `GET` | `/leaderboard` | `authenticated` | any | none | Zod | global |
| `GET` | `/me` | `authenticated` | any | none | Zod | global |
| `GET` | `/me/achievements` | `authenticated` | participant | none | Zod | global |
| `GET` | `/me/certificate.pdf` | `authenticated` | participant | none | rawStream | global |
| `GET` | `/me/progress` | `authenticated` | participant | none | Zod | global |
| `GET` | `/metrics` | `public` | public | none | rawStream | global |
| `POST` | `/mission/exit-code` | `authenticated` | participant | body | Zod | 500/1 minute |
| `GET` | `/mission/public` | `public` | public | none | Zod | global |
| `GET` | `/public/case-walkthrough` | `public` | public | none | Zod | global |
| `GET` | `/readyz` | `public` | public | none | Zod | global |
| `GET` | `/spectator/leaderboard` | `public` | public | query | Zod | global |
| `GET` | `/stages/:position/evidence` | `authenticated` | participant | params | Zod | global |
| `POST` | `/stages/:position/hints/:level` | `authenticated` | participant | params | Zod | 500/1 minute |
| `POST` | `/stages/:position/submit` | `authenticated` | participant | body+params | Zod | 500/1 minute |
| `GET` | `/team/board` | `authenticated` | participant | none | Zod | global |
| `POST` | `/team/board` | `authenticated` | participant | body | Zod | global |
| `DELETE` | `/team/board/:id` | `authenticated` | participant | params | Zod | global |
| `PATCH` | `/team/board/:id` | `authenticated` | participant | body+params | Zod | global |
| `GET` | `/team/chat` | `authenticated` | participant | query | Zod | global |
| `POST` | `/team/chat` | `authenticated` | participant | body | Zod | global |
| `GET` | `/team/findings` | `authenticated` | participant | none | Zod | global |
| `POST` | `/team/findings` | `authenticated` | participant | body | Zod | global |
| `GET` | `/team/notes` | `authenticated` | participant | none | Zod | global |
| `PUT` | `/team/notes` | `authenticated` | participant | body | Zod | global |
| `GET` | `/team/presence` | `authenticated` | participant | none | Zod | global |
| `GET` | `/team/suspects` | `authenticated` | participant | none | Zod | global |
| `PUT` | `/team/suspects` | `authenticated` | participant | body | Zod | global |
| `GET` | `/team/timeline` | `authenticated` | participant | none | Zod | global |
| `PUT` | `/team/timeline` | `authenticated` | participant | body | Zod | global |
| `POST` | `/teams` | `authenticated` | participant | body | Zod | global |
| `POST` | `/teams/join` | `authenticated` | participant | body | Zod | global |
| `POST` | `/teams/leave` | `authenticated` | participant | none | Zod | global |
| `GET` | `/teams/me` | `authenticated` | participant | none | Zod | global |
| `PATCH` | `/teams/me` | `authenticated` | participant | body | Zod | global |
| `POST` | `/teams/me/ready` | `authenticated` | participant | none | Zod | global |
| `POST` | `/teams/me/swap-roles` | `authenticated` | participant | none | Zod | global |
| `POST` | `/telemetry/focus` | `authenticated` | participant | body | Zod | 10/1 minute |
| `GET` | `/time` | `public` | public | none | Zod | global |
