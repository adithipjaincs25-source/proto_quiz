# Authentication & RBAC

## Endpoints

| Method | Path | Policy | Purpose |
| --- | --- | --- | --- |
| `POST` | `/auth/register` | Public | Self-register with `EVENT_REGISTRATION_CODE`, optional Turnstile, and password policy |
| `POST` | `/auth/login` | Public | Constant-time Argon2id login; issues cookies or `mfaToken` if 2FA enabled |
| `POST` | `/auth/2fa/login` | Public | Complete step 2 with 6-digit TOTP or single-use recovery code |
| `POST` | `/auth/refresh` | Public (cookie) | Rotate refresh token; revokes family on reuse |
| `POST` | `/auth/logout` | Authenticated | Revoke current session and clear cookies |
| `POST` | `/auth/logout-all` | Authenticated | Revoke all sessions for the current user |
| `POST` | `/auth/change-password` | Authenticated | Verify current password, update hash, revoke sessions |
| `POST` | `/auth/2fa/enroll` | Authenticated | Generate AES-256-GCM encrypted TOTP secret + QR data URL |
| `POST` | `/auth/2fa/verify` | Authenticated | Verify TOTP code, enable 2FA, issue 10 single-use recovery codes |
| `GET` | `/me` | Authenticated | Return whitelisted user profile fields |
| `POST` | `/admin/users/:id/revoke-sessions` | `organizer` / `admin` (+ 2FA) | Force-logout target user |
| `POST` | `/admin/users/:id/reset-password` | `organizer` / `admin` (+ 2FA) | Set one-time temp password with `must_change_password = true` |

## RBAC & Deny-by-Default

- Every route must declare `config.authPolicy`. Missing `authPolicy` fails startup (`onReady`).
- `requireAuth` validates the 10-minute HS256 JWT and verifies the active session ID against Redis `user:{id}:sid` (with PostgreSQL fallback if Redis is down).
- `requireRole` enforces role membership and blocks `organizer` / `admin` accounts until `totpEnabled = true`.
- `requireTeamMember` resolves the caller's team from `team_members` in PostgreSQL—never from client-supplied `teamId`.
