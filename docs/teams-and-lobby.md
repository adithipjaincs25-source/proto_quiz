# Teams & Lobby

## Participant Endpoints

All participant team endpoints derive the caller's identity and team membership exclusively from the authenticated session (`requireAuth` + `requireTeamMember`). Client-supplied `teamId` values are never trusted.

| Method | Path | Purpose |
| --- | --- | --- |
| `POST` | `/teams` | Create a 2-agent team (caller becomes `agent1`, 6-char unambiguous `crypto.randomInt` invite code) |
| `POST` | `/teams/join` | Join by `{ code }` inside a `SELECT ... FOR UPDATE` transaction (max 2 members) |
| `POST` | `/teams/leave` | Leave team before mission start (disbands if empty) |
| `PATCH` | `/teams/me` | Rename team (unique, 3–40 chars, profanity-filtered) |
| `POST` | `/teams/me/swap-roles` | Two-party role swap confirmation (`agent1` ↔ `agent2`) |
| `POST` | `/teams/me/ready` | Toggle caller ready state; team becomes `ready` when both agents are ready |
| `GET` | `/teams/me` | Return whitelisted team state and members (`displayName`, `agentRole`, `ready`) |

## Organizer & Judge Endpoints

- **Users**: `GET /admin/users` (search/filter/paginate), `PATCH /admin/users/:id`, `DELETE /admin/users/:id` (soft-delete + session revocation).
- **CSV Bulk Import**: `POST /admin/import/users` and `POST /admin/import/teams` with `dry_run=true|false` (max 1 MB, 2000 rows, atomic commit, formula-injection-sanitized credentials CSV).
- **Teams**: `GET /admin/teams`, `GET /admin/teams/:id`, `POST /admin/teams/:id/merge-into/:otherId`, `POST /admin/teams/:id/move-member`, `POST /admin/teams/:id/disband`, `POST /admin/teams/:id/force-ready`.
- **Judge Role**: Read-only access to `GET /admin/users`, `GET /admin/teams`, and `GET /admin/teams/:id`.
