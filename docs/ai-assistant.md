# AI Assistant (Optional)

All AI features are gated behind `AI_ENABLED=true` and `ANTHROPIC_API_KEY`. When disabled, the backend runs normally and AI routes return `503 AI_DISABLED`.

## Guardrails & Leak Prevention

- **Client Wrapper (`src/lib/ai.ts`)**: Calls the Anthropic Messages API using `AI_MODEL` (default `claude-sonnet-4-20250514`), 10s timeout, `max_tokens` cap, exponential-backoff retries, circuit breaker (opens after 5 consecutive failures for 60s), and daily budget enforcement (`AI_DAILY_BUDGET_CALLS`). Every call is logged to `ai_usage`.
- **Socratic Coach (`POST /ai/coach`)**:
  - Rate-limited to 1 request / 20s per team and max 6 requests per stage.
  - Receives ONLY unlocked stage evidence; the answer key is never sent to the model.
  - Untrusted student questions are wrapped in `<untrusted_student_question>` delimiters.
  - **Output Leak Filter**: Scans 1–5 word sliding n-grams of the model response against `answer_fields.answer_hmac` (`ANSWER_HMAC_PEPPER`) and exit-code patterns; any match is replaced with a safe Socratic fallback.
- **Organizer AI Tools**: `POST /admin/ai/debrief/:teamId` (cached 1h) and `POST /admin/ai/anomalies`.
