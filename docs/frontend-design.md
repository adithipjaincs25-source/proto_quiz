# Front-end Design Contract (Vue 3 — UI TBD)

> Visual styling and component layouts are TBD for the separate Vue 3 repository. This page defines the backend contract the front end consumes.

## Client State Model
- **Auth**: Cookie-based (`httpOnly` access + refresh cookies). Call `GET /auth/csrf` on boot and attach `x-csrf-token` on all mutations.
- **Mission & Resume**: On page load/reconnect, call `GET /me/progress` + `GET /time` to compute `clockOffsetMs = serverNowMs - Date.now()`.
- **Realtime**: Connect `EventSource('/events', { withCredentials: true })`; fall back to `GET /events/poll?since=` if blocked.

## Launch-Moment Thundering Herd Guidance
When `mission.live` arrives, stagger the initial `GET /stages/1/evidence` fetch with `0–1500 ms` random jitter and use exponential backoff on `429`/`503` responses.
