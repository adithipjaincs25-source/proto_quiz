# Security Architecture

See [Threat Model](./security/threat-model.md) for the full asset, actor, and mitigation mapping, and `SECURITY_CHECKLIST.md` for the OWASP Top 10 (2021) mapping.

## Controls, Rationale, and Rejected Alternatives

- **httpOnly, Secure, SameSite=Strict Cookies + Double-Submit CSRF** (rejected `localStorage` JWTs): `localStorage` is readable by any XSS payload; `httpOnly` cookies isolate tokens from JavaScript, while `SameSite=Strict` + double-submit `x-csrf-token` + `Origin` verification block CSRF.
- **Argon2id (19 MiB+)** (rejected `bcrypt`): Argon2id is memory-hard and resists GPU/ASIC cracking; `bcrypt` is capped at 4 KiB and truncates passwords at 72 bytes.
- **HMAC-SHA256 + `ANSWER_HMAC_PEPPER`** (rejected plain SHA-256 or storing plaintext answers): Plain hashes of short answers (like `C`, `2`, `Dock 14`) are trivially dictionary-attacked if the DB leaks; peppered HMACs remain opaque without the server-side `ANSWER_HMAC_PEPPER`.
- **PostgreSQL RLS (`withTeamRls`) as Defense in Depth** (rejected app-layer checks alone): Even if a query forgets a `WHERE team_id = ...` clause, PostgreSQL Row-Level Security restricts team-scoped tables to `app.team_id`.
- **Server-Sent Events over WebSockets** (rejected `ws`/`socket.io`): Unidirectional server-to-client fan-out uses standard HTTP, eliminates WebSocket upgrade/frame overhead, and supports automatic `Last-Event-ID` resume.
- **No Client-Side Trust**: Every route validates `body`/`params`/`query` with Zod (`.strict()` rejecting unknown keys), enforces JSON depth <= 10, serializes through explicit whitelist schemas, and resolves `teamId` from the authenticated session.
- **Tamper-Evident Audit Log & Soft Anti-Cheat**: `audit_log` is append-only (DB trigger) and SHA-256 hash-chained (`GET /admin/audit/verify`). Anti-cheat signals (`security_flags`) inform organizers without automatic penalties.
