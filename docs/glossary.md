# Glossary

- **Agent 1 (Technical)**: Team role receiving technical logs, tables, and server artifacts.
- **Agent 2 (Digital)**: Team role receiving emails, drive maps, and digital artifacts.
- **ANSWER_HMAC_PEPPER**: Server-only secret used to HMAC-SHA256 normalize answers; never leaves the server.
- **OCC (Optimistic Concurrency Control)**: Version-column check (`If-Match` / `version`) preventing silent overwrites.
- **RLS (Row-Level Security)**: PostgreSQL policy layer restricting team-scoped rows to `app.team_id`.
- **Single-Flight Coalescing**: Deduplicating concurrent cache misses for the same key into one DB query.
