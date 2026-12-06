# Mission Engine & Timer

## State Machine

`missions.status` follows a strict state machine enforced inside a `SELECT ... FOR UPDATE` PostgreSQL transaction and audit-logged:

`draft → scheduled → live ⇄ paused → ended → frozen`

Illegal transitions return `409 ILLEGAL_TRANSITION`.

## Endpoints

| Method | Path | Policy | Purpose |
| --- | --- | --- | --- |
| `GET` | `/time` | Public | Server UTC timestamp (`serverNowMs`) |
| `GET` | `/mission/public` | Public | Public mission name, status, `scheduledStart`, `serverNowMs` |
| `GET` | `/me/progress` | Participant | Resume state: mission timer, 5 stages (`locked`/`open`/`solved`), `exitCodeUnlocked` |
| `POST` | `/admin/missions` | Organizer / Admin | Create mission + stages |
| `PATCH` | `/admin/missions/:id` | Organizer / Admin | Update mission settings |
| `PUT` | `/admin/missions/:id/stages` | Organizer / Admin | Upsert stages 1..5 |
| `POST` | `/admin/missions/:id/transition` | Organizer / Admin | Execute legal state transition |
| `POST` | `/admin/mission/lockdown` | Organizer / Admin | Toggle emergency lockdown (`423` on participant writes, cached 1s in Redis) |
| `POST` | `/admin/missions/:id/teams/:teamId/start` | Organizer / Admin | Manually start a team |
| `POST` | `/admin/missions/:id/clone` | Organizer / Admin | Clone mission, stages, evidence, answers, hints |
| `POST` | `/admin/missions/:id/reset-rehearsal` | Organizer / Admin | Reset rehearsal state (requires `admin` + `confirm: "RESET_LIVE_MISSION"` if ever live) |
