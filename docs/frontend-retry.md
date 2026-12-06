# Retry, Refresh & Jitter Strategy

All HTTP calls flow through `ApiClient` (`apps/web/src/api/client.ts`):

- **Single-Flight 401 Refresh**: If multiple concurrent requests return `401 Unauthorized`, `refreshSingleFlight()` executes **exactly one** `POST /auth/refresh` call while other callers await the same promise, then replays all queued requests once refreshed.
- **429 / 503 Backoff + Jitter**: Honors `Retry-After` headers (seconds or HTTP-date) with up to 250 ms random jitter (capped at 30 s), or exponential backoff (`300ms * 2^attempt + jitter`) for transient `503` responses.
- **Go-Live Stampede Protection**: When the pre-launch countdown reaches `00:00`, clients wait a random `0–1500 ms` (`launchJitterMs(1500)`) before requesting `GET /stages/1/evidence` so 500 concurrent students do not spike the API in the same millisecond.
- **Idempotency Keys**: Stage answer submissions attach a client-generated UUID `Idempotency-Key` and disable the submit button while in flight.
