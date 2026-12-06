# NexaCorp Round 2 — Threat Model

## Critical Assets
1. **Answer Key & Exit Code** (`answer_fields.answer_hmac`, `missions.exit_code_hmac`, `ANSWER_HMAC_PEPPER`)
2. **Account Credentials & Sessions** (`users.password_hash`, `users.totp_secret_enc`, `sessions.refresh_hash`, JWT secrets)
3. **Locked Stage Evidence & Signed Assets** (`evidence_items` for locked stages, `ASSET_SIGNING_SECRET`)
4. **Scores, Leaderboard & Audit Trail** (`score_events`, `submissions`, `teams.final_score`, `audit_log`)
5. **Participant PII** (`users.email`, `users.display_name`, `users.roll_no`)

## Threat Actors
- **Curious Student**: Inspects network traffic, DevTools, and API responses for hidden answers or upcoming stages.
- **Cheating Team**: Shares answers across teams, replays refresh tokens, races team joins, or abuses AI coach via prompt injection.
- **Scraper / Bot**: Automates registration, brute-forces login/2FA, or floods chat/submissions.
- **Malicious Insider (Organizer/Judge)**: Attempts unauthorized mutations (judge) or tampering with `audit_log` / `submissions`.
- **External Attacker**: Attempts CSRF, XSS, SQL injection, IDOR, `alg=none` JWT forgery, or DoS via oversized/deep JSON.

## Mitigations Mapped to Code
- **Answer Key Isolation**: HMAC-SHA256 + `ANSWER_HMAC_PEPPER` (`src/lib/answers.ts`), never stored plaintext, stripped by Zod response schemas (`src/modules/evidence/schema.ts`), verified by automated leak tests (`evidence.test.ts`, `security-hardening.test.ts`).
- **Session & Auth Hardening**: Argon2id, `httpOnly`/`Secure`/`SameSite=Strict` cookies, refresh rotation + family revocation (`src/modules/auth/service.ts`), Redis single-session allowlist (`src/plugins/auth.ts`), mandatory TOTP 2FA for organizers/admins.
- **Authorization & RLS**: Deny-by-default `authPolicy` (`src/plugins/auth.ts`), server-derived `teamId`, PostgreSQL RLS policies (`0008_rls_and_timeouts.sql`, `src/db/rls.ts`).
- **Tamper-Evident Audit & Append-Only DB**: `prevent_append_only_mutation()` triggers (`0001_triggers_and_roles.sql`) + advisory-locked SHA-256 hash chain (`src/lib/audit.ts`, `GET /admin/audit/verify`).
- **Anti-Cheat (Soft Signals Only)**: `src/modules/security/anti-cheat.ts` logs `security_flags` without auto-penalizing; organizers review via `GET /admin/flags`.
