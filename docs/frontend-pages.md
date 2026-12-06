# Front-end Page Map & Route Guards

All routes in `apps/web/src/router/index.ts` are lazy-loaded and guarded before navigation:

| Route | View | Guard / Roles | Purpose |
| --- | --- | --- | --- |
| `/login` | `LoginView` | Public | Email/password + TOTP login |
| `/register` | `RegisterView` | Public | Registration with event code + Turnstile |
| `/change-password` | `ChangePasswordView` | Auth (`allowMustChangePassword`) | Forced password rotation |
| `/2fa` | `TwoFactorEnrollView` | Auth | TOTP enrollment & recovery codes |
| `/lobby` | `LobbyView` | `participant` | Create/join team, role swap, countdown |
| `/mission/:stage?` | `MissionView` | `participant` | 5-stage investigation shell & collab |
| `/achievements` | `AchievementsView` | `participant` | Unlocked badges & PDF certificate |
| `/tutorial` | `TutorialView` | Public | Practice clock-offset & Base64 puzzle |
| `/leaderboard` | `LeaderboardView` | Auth | Live standings (respects freeze/reveal) |
| `/spectator` | `SpectatorView` | Signed `?token=` | High-contrast war-room screen (10s refresh) |
| `/admin` | `AdminView` | `organizer`, `admin`, `judge` (RO) | Organizer console & content editor |
| `/replay/:teamId` | `ReplayView` | `organizer`, `admin`, `judge` | Step-by-step team investigation replay |
| `/walkthrough` | `WalkthroughView` | Public | Post-event official case walkthrough |
