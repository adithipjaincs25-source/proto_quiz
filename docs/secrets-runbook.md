# Secrets Backup & Rotation Runbook

## 1. Critical Secrets Inventory

| Variable | Purpose | Impact if Lost |
| --- | --- | --- |
| `ANSWER_HMAC_PEPPER` | Server-side HMAC-SHA256 verification of stage answers & exit code | Stored HMAC hashes cannot be verified. **Must reseed answers from secure offline `seed/mission.private.json`.** |
| `FIELD_ENCRYPTION_KEY` | AES-256-GCM encryption for TOTP secrets & encrypted fields (`k1:v1:...`) | Existing encrypted TOTP secrets cannot be decrypted; affected organizers/users must re-enroll 2FA. |
| `JWT_ACCESS_SECRET` / `JWT_REFRESH_SECRET` | Signing access & refresh tokens | Rotating without overlap logs active users out. |
| `COOKIE_SECRET` / `ASSET_SIGNING_SECRET` | Cookie signing & signed evidence URLs | Rotating invalidates active signed asset URLs (clients auto-refresh). |

## 2. Offline Backup Requirement

- Keep `seed/mission.private.json` and production `.env` secrets in an **encrypted offline password manager / vault** outside Git.
- Never commit `seed/mission.private.json` or `load/credentials.json` (enforced by `.gitignore`, `.gitleaks.toml`, and `seed-secrecy.test.ts`).

## 3. Key-ID Encryption Rotation (`FIELD_ENCRYPTION_KEY`)

Encrypted values use the format `k<keyId>:v1:<iv>:<tag>:<ciphertext>`.

1. Keep the previous key in `FIELD_ENCRYPTION_KEY_PREV` during the rotation window.
2. Deploy with the new primary key in `FIELD_ENCRYPTION_KEY` (`k2`).
3. New writes encrypt with the new key; reads try primary and fall back to `FIELD_ENCRYPTION_KEY_PREV`.
4. Run a background re-encryption job, then remove `FIELD_ENCRYPTION_KEY_PREV`.

## 4. Zero-Downtime JWT Secret Rotation

1. Set `JWT_ACCESS_SECRET_PREV` to the outgoing access secret and deploy the new `JWT_ACCESS_SECRET`.
2. Verify tokens against `JWT_ACCESS_SECRET` first, falling back to `JWT_ACCESS_SECRET_PREV` for up to 15 minutes (1 access-token TTL).
3. Remove `JWT_ACCESS_SECRET_PREV` after all prior access tokens have expired.

## 5. Clock Sync (NTP)

Ensure host servers run NTP/chrony with drift < 100 ms so JWT `exp`/`nbf`, signed evidence URLs, and `/time` stay synchronized across all instances.
