# Admin, Leaderboard & Analytics

## Leaderboard & Tie-Breaks

- **Redis Sorted Set (`lb:{missionId}`)**: Encodes deterministic tie-breaks into a single composite score: `(finalScore, fewer hintsUsed, faster elapsedSeconds)`.
- **Micro-Cache**: `GET /leaderboard` serves from a 2-second in-memory micro-cache.
- **Freeze & Spectator Screen**: While `results_revealed = false` and `live_board_enabled = false`, participants see only their own rank band (`Top 10%`, `Top 25%`, etc.). Organizers can generate expiring HMAC-signed tokens (`POST /admin/leaderboard/spectator-token`) for `GET /spectator/leaderboard?token=...`.
- **Rebuild**: `POST /admin/leaderboard/rebuild` reconstructs `lb:{missionId}` from PostgreSQL.

## Organizer & Judge Endpoints

- `GET /admin/progress`: Paginated team stage, solved count, hints used, last activity, and online count (cached 2s).
- `GET /admin/submissions`: Filterable by team, stage, correctness, and time range (`correctFields` only, never plaintext).
- `GET /admin/analytics`: SQL aggregates (solve rate, mean/median solve time, wrong attempts, hint usage by level; cached 10s).
- `POST /admin/teams/:id/disqualify` & `reinstate`: Removes/restores leaderboard entry, revokes member sessions, audit-logged.
- `GET /admin/export/results.csv`, `results.xlsx`, `shortlist?top=N`: Formula-injection sanitized exports.
- `GET /admin/audit`: Filterable audit log viewer.
- `GET /admin/teams/:id/replay`: Ordered post-event investigation timeline.
- `GET /me/achievements`, `GET /me/certificate.pdf` (`pdf-lib`, gated by `results_revealed`), `GET /public/case-walkthrough` (gated by `ended` + `writeup_public`).
