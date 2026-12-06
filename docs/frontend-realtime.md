# Front-end Realtime Handling

`apps/web/src/services/realtime.ts` manages a single `EventSource` connection to `/events`:

1. **Single Connection**: Mounted once on authenticated boot; exposes a typed event bus to `mission`, `team`, and `collab` stores.
2. **Last-Event-ID & Reconnect**: Tracks the latest `id` from incoming SSE frames and reconnects with exponential backoff + jitter on transient network drops.
3. **Automatic Polling Fallback**: If `EventSource` fails repeatedly (e.g., strict corporate proxy), the service switches to `GET /events/poll?cursor=...` and surfaces the connection mode (`SSE` / `POLLING` / `OFFLINE`) in the UI.
4. **Authoritative Resume**: On initial load or reconnect, `MissionView` calls `GET /me/progress` to rebuild exact stage locks, score, hints, and overlays (`paused`, `lockdown`, `ended`, `disqualified`).
