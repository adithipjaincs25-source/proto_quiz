# Realtime & Collaboration (SSE)

## Why Server-Sent Events (SSE) Instead of WebSockets

- **Asymmetric Traffic**: In NexaCorp Round 2, 95%+ of realtime traffic is server-to-client (mission state flips, announcements, leaderboard updates, partner findings, board/note sync). Client-to-server mutations already go over authenticated, Zod-validated HTTP endpoints.
- **Lower Memory & Simpler Scaling**: SSE uses standard HTTP/1.1 or HTTP/2 streams with zero WebSocket frame/upgrade overhead, easily staying well within a single Node 20 container's memory budget at 500+ concurrent students.
- **Built-in Reconnect & `Last-Event-ID`**: Browsers automatically reconnect `EventSource` on campus Wi-Fi blips and send `Last-Event-ID`, which our backend replays from a 200-event, 10-minute-TTL Redis list per channel (`sse:history:{channel}`).
- **Proxy-Friendly**: Setting `X-Accel-Buffering: no` and `Cache-Control: no-cache, no-transform` prevents reverse-proxy buffering, and `GET /events/poll?since=` provides an automatic fallback if a strict firewall blocks long-lived streams.

## Channel Scoping & Limits

- `GET /events`: One stream per user (hard cap 1500 per instance), 20s `: heartbeat` comment, backpressure drop on slow clients.
- Channels are authorized server-side from the session:
  - `mission` (all authenticated users)
  - `team:{teamId}` (resolved from `team_members` in PostgreSQL)
  - `org` (`organizer`, `admin`, `judge` only)

## Collaboration Surfaces

- **Notes** (`GET/PUT /team/notes`): Optimistic concurrency (`409` returns current content + version), 20 KB limit (`413`), last 20 versions retained.
- **Evidence Board** (`CRUD /team/board`): Max 200 items, version-checked, `refEvidenceId` validated against unlocked stages.
- **Findings** (`POST/GET /team/findings`): Direct partner handoff across Agent 1 / Agent 2.
- **Team Chat** (`POST/GET /team/chat`): Plain text (max 500 chars), HTML-escaped on output, 10 msgs / 10s rate limit, last 200 retained.
- **Timeline & Suspect Matrix** (`GET/PUT /team/timeline`, `GET/PUT /team/suspects`): Version-checked working surfaces.
- **Announcements & Live Feed** (`POST /admin/announcements`, `GET /announcements`, `GET /feed/public`).
