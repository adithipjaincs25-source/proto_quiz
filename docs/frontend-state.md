# Front-end State Model

The Vue 3 client uses **Pinia** composition stores with strict separation between server-authoritative state and ephemeral UI state:

- **`auth`** (`src/stores/auth.ts`): authenticated user profile (`id`, `email`, `displayName`, `role`, `mustChangePassword`, `totpEnabled`), `mfaToken` during 2FA login, and session lifecycle (`fetchMe`, `login`, `complete2fa`, `logout`). Passwords are never stored after submit.
- **`mission`** (`src/stores/mission.ts`): `/me/progress` snapshot, `/mission/public` metadata, server clock offset (`serverOffsetMs`), per-stage evidence cache keyed by stage position with `If-None-Match` ETag tracking, and announcements.
- **`team`** (`src/stores/team.ts`): team roster, Agent 1 / Agent 2 roles, ready state, invite code, and role-swap state.
- **`collab`** (`src/stores/collab.ts`): team notes (with optimistic `version` and `notesSaveState`), pinboard items & connections, partner findings + `unreadFindings`, team chat, timeline events, suspect matrix, and partner presence.
- **`admin`** (`src/stores/admin.ts`): live progress, submissions, stage analytics, users/teams, security flags, audit log + hash verification, and spectator token generation.
- **`time`** & **`toast`**: 5-minute `/time` drift sync and global toast notifications.
