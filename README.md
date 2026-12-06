# Protocol Quiz Portal

A college-event quiz portal with a browser-only player experience and an Express/SQLite server. Public hosting uses Vercel for the site and Turso for persistent SQLite-compatible storage.

## Public website

Players and administrators only need a browser. Node.js runs on the server, not on each player's laptop.

To publish:

1. Push this project to a Git provider, then import that repository into a Vercel project. Vercel also supports deploying the folder with `npx vercel` after signing in with `npx vercel login`.
2. Connect a Turso database to the Vercel project using the Turso integration, or create a Turso database and add `TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN` to the Vercel project's environment variables.
3. Set `ADMIN_USER`, `ADMIN_PASSWORD`, and `SESSION_SECRET` in Vercel. The admin username and password must each be at least 8 characters. Use a long, random session secret and keep it stable across deployments.
4. Deploy to Production. Vercel provides a public `*.vercel.app` URL that people can open from any laptop; they do not install Node or run a local server.

The deployed app uses Turso because Vercel function filesystems do not persist application data between invocations. The local `data/quiz.sqlite` file is used only when running outside Vercel. The app detects the Turso environment variables and uses the remote SQLite-compatible database automatically.

For a database backup, use the Turso CLI while authenticated: `turso db export <database-name> --output-file protocol-backup.db`.

## Run locally

Local development requires Node.js 22 or newer and npm. Set credentials in PowerShell, generate a session secret once, save it securely, and reuse the same value after restarts:

```powershell
$env:ADMIN_USER = "eventadmin"
$env:ADMIN_PASSWORD = "use-a-unique-password"
node -p "require('node:crypto').randomBytes(32).toString('base64url')"
$env:SESSION_SECRET = "paste-the-saved-secret-here"
npm install
npm start
```

The server listens on port `3000` by default and prints a LAN URL. To use a different port, set `$env:PORT` before `npm start`. Local SQLite is stored at `data/quiz.sqlite`; stop the server before copying that file for backup.

## Event operation

Open the public URL and select **Admin** to sign in. Generate team IDs and download the credential CSV before distributing team slips. Open the quiz when teams are ready. Players select **Player**, sign in with their team ID and password, then enter their team and member names at first login.

## Load test

Run `npm run loadtest` to start a temporary local server and database, simulate 50 teams signing in, starting, answering all 10 questions, and submitting, then report errors and p95 request and workflow latency. The temporary test data is removed afterward and does not change the event database.

## Proctoring limits

The portal requests fullscreen where supported and detects when the quiz page is hidden, loses focus, exits fullscreen, or closes. Those events submit the attempt and are recorded with timestamps. A browser cannot block players from opening other apps, using another device, or otherwise bypassing browser checks. Invigilators are still needed during the event.
