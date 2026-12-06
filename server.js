const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const os = require('node:os');
const express = require('express');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const bcrypt = require('bcryptjs');

const envPath = path.join(__dirname, '.env');
if (fs.existsSync(envPath) && typeof process.loadEnvFile === 'function') {
  try {
    process.loadEnvFile(envPath);
  } catch {
    // Ignore if already loaded or unreadable
  }
}

const db = require('./db');

for (const name of ['ADMIN_USER', 'ADMIN_PASSWORD', 'SESSION_SECRET']) {
  if (!process.env[name] || (name !== 'SESSION_SECRET' && process.env[name].length < 8)) {
    throw new Error(`${name} is required${name === 'SESSION_SECRET' ? '' : ' and must be at least 8 characters'}.`);
  }
}

const adminHash = bcrypt.hashSync(process.env.ADMIN_PASSWORD, 12);
const app = express();
const PORT = Number(process.env.PORT || 3000);
const questions = require('./data/questions.json');
const SESSION_MS = 12 * 60 * 60 * 1000;
const QUIZ_MS = 20 * 60 * 1000;
const QUESTION_MS = 2 * 60 * 1000;
const cookieName = 'protocol_session';
const secureCookie = Boolean(process.env.VERCEL) || process.env.NODE_ENV === 'production';

app.disable('x-powered-by');
if (process.env.VERCEL) app.set('trust proxy', 1);
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'"],
      imgSrc: ["'self'", 'data:', 'blob:'],
      connectSrc: ["'self'"],
    },
  },
}));
app.use(express.json({ limit: '32kb' }));
app.use(express.static(path.join(__dirname, 'public')));

const r2DistDir = path.join(__dirname, 'apps', 'web', 'dist');
if (fs.existsSync(r2DistDir)) {
  app.use('/r2', express.static(r2DistDir));
  app.get(['/r2', '/r2/*'], (req, res) => {
    res.sendFile(path.join(r2DistDir, 'index.html'));
  });
}

const loginIpLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 100, standardHeaders: 'draft-7', legacyHeaders: false,
  message: { error: 'Too many login attempts from this network. Try again later.' } });
const loginAccountLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: 'draft-7', legacyHeaders: false,
  keyGenerator: req => String(req.body?.teamId || req.body?.username || 'missing').trim().toLowerCase(),
  message: { error: 'Too many login attempts. Try again later.' } });

const asyncRoute = handler => (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
const fail = (res, status, message) => res.status(status).json({ error: message });
const databaseReady = db.init();
app.use((req, res, next) => databaseReady.then(() => next()).catch(next));

function tokenDigest(token) {
  return crypto.createHmac('sha256', process.env.SESSION_SECRET).update(token).digest('hex');
}
async function getSession(req) {
  const raw = req.headers.cookie?.split(';').map(x => x.trim()).find(x => x.startsWith(`${cookieName}=`))?.slice(cookieName.length + 1);
  if (!raw) return null;
  let token;
  try { token = decodeURIComponent(raw); } catch { return null; }
  return (await db.get('SELECT * FROM quiz_sessions WHERE token_hash = ? AND expires_at > ?', tokenDigest(token), Date.now())) || null;
}
function requireRole(role) {
  return asyncRoute(async (req, res, next) => {
    const session = await getSession(req);
    if (!session || session.role !== role) return fail(res, 403, 'Forbidden');
    req.session = session;
    next();
  });
}
async function issueSession(res, role, principalId) {
  const token = crypto.randomBytes(32).toString('base64url');
  const now = Date.now();
  await db.run('INSERT INTO quiz_sessions (role, principal_id, token_hash, created_at, expires_at) VALUES (?, ?, ?, ?, ?)',
    role, principalId, tokenDigest(token), now, now + SESSION_MS);
  res.cookie(cookieName, token, { httpOnly: true, sameSite: 'lax', secure: secureCookie, path: '/', maxAge: SESSION_MS });
}
function safeQuestions() {
  return questions.map(({ answer, accepted, ...question }) => question);
}
async function quizIsOpen() {
  return (await db.get("SELECT value FROM quiz_config WHERE key = 'quiz_open'"))?.value === 'true';
}
async function addQuestionTime(teamId, questionId, elapsed) {
  if (!questionId || elapsed <= 0) return;
  await db.run(`INSERT INTO quiz_answers (team_id, question_id, used_ms) VALUES (?, ?, ?)
    ON CONFLICT(team_id, question_id) DO UPDATE SET used_ms = CASE WHEN quiz_answers.used_ms + EXCLUDED.used_ms > ? THEN ? ELSE quiz_answers.used_ms + EXCLUDED.used_ms END`,
  teamId, questionId, Math.min(QUESTION_MS, elapsed), QUESTION_MS, QUESTION_MS);
}
async function heartbeat(teamId, questionId, now = Date.now()) {
  const clock = await db.get('SELECT question_id, heartbeat_at FROM quiz_question_clock WHERE team_id = ?', teamId);
  if (clock?.question_id && clock.heartbeat_at) {
    await addQuestionTime(teamId, clock.question_id, Math.min(6000, Math.max(0, now - clock.heartbeat_at)));
  }
  await db.run(`INSERT INTO quiz_question_clock (team_id, question_id, heartbeat_at) VALUES (?, ?, ?)
    ON CONFLICT(team_id) DO UPDATE SET question_id = EXCLUDED.question_id, heartbeat_at = EXCLUDED.heartbeat_at`, teamId, questionId, now);
  return (await db.get('SELECT COALESCE(used_ms, 0) AS used_ms FROM quiz_answers WHERE team_id = ? AND question_id = ?', teamId, questionId))?.used_ms || 0;
}
async function grade(teamId) {
  const answers = new Map((await db.all('SELECT question_id, answer FROM quiz_answers WHERE team_id = ?', teamId)).map(row => [row.question_id, row.answer || '']));
  return questions.reduce((score, question) => {
    const submitted = String(answers.get(question.id) || '').trim();
    const correct = question.type === 'mcq'
      ? submitted.toUpperCase() === question.answer.toUpperCase()
      : question.accepted.some(item => submitted.toUpperCase() === item.trim().toUpperCase());
    return score + Number(correct);
  }, 0);
}
async function submitAttempt(teamId, reason, now = Date.now()) {
  const team = await db.get('SELECT started_at, submitted_at FROM quiz_teams WHERE id = ?', teamId);
  if (!team?.started_at || team.submitted_at) return false;
  const clock = await db.get('SELECT question_id FROM quiz_question_clock WHERE team_id = ?', teamId);
  if (clock?.question_id) await heartbeat(teamId, clock.question_id, now);
  await db.run('UPDATE quiz_teams SET submitted_at = ?, submit_reason = ?, score = ?, total_time_ms = ? WHERE id = ? AND submitted_at IS NULL',
    now, reason, await grade(teamId), Math.max(0, now - team.started_at), teamId);
  return true;
}
async function autoSubmitDue(teamId, now = Date.now()) {
  const team = await db.get('SELECT started_at, submitted_at FROM quiz_teams WHERE id = ?', teamId);
  if (team?.started_at && !team.submitted_at && now >= team.started_at + QUIZ_MS) await submitAttempt(teamId, 'timeout', now);
}
async function playerState(teamId) {
  const team = await db.get('SELECT * FROM quiz_teams WHERE id = ?', teamId);
  const state = { teamName: team.team_name, quizOpen: await quizIsOpen(), startedAt: team.started_at, submittedAt: team.submitted_at, serverTime: Date.now() };
  if (team.submitted_at) {
    state.result = `You answered ${team.score} out of 10 correctly.`;
    return state;
  }
  const rows = await db.all('SELECT question_id, answer, used_ms FROM quiz_answers WHERE team_id = ?', teamId);
  state.answers = Object.fromEntries(rows.map(row => [row.question_id, row.answer || '']));
  state.usedMs = Object.fromEntries(rows.map(row => [row.question_id, row.used_ms]));
  state.deadlineAt = team.started_at ? team.started_at + QUIZ_MS : null;
  return state;
}
async function leaderboardRows() {
  const now = Date.now();
  if (process.env.VERCEL) {
    const due = await db.all('SELECT id FROM quiz_teams WHERE started_at IS NOT NULL AND submitted_at IS NULL');
    for (const team of due) await autoSubmitDue(team.id, now);
  }
  return (await db.all(`SELECT id, team_name, member_one, member_two, started_at, submitted_at, submit_reason, score,
      CASE WHEN total_time_ms IS NOT NULL THEN total_time_ms
           WHEN started_at IS NOT NULL THEN CASE WHEN ? > started_at THEN ? - started_at ELSE 0 END ELSE NULL END AS elapsed_ms
    FROM quiz_teams ORDER BY CASE WHEN score IS NULL THEN 1 ELSE 0 END, score DESC,
      CASE WHEN elapsed_ms IS NULL THEN 1 ELSE 0 END, elapsed_ms ASC, length(id), id`, now, now))
    .map(team => ({
      teamId: team.id, teamName: team.team_name || '', memberOne: team.member_one || '', memberTwo: team.member_two || '',
      score: team.score, totalTimeMs: team.elapsed_ms, submitReason: team.submit_reason,
      status: team.submitted_at ? 'submitted' : team.started_at ? 'in progress' : 'not started'
    }));
}
async function resultDetails(teamId) {
  const team = await db.get('SELECT id, team_name, member_one, member_two, started_at, submitted_at, submit_reason, score, total_time_ms FROM quiz_teams WHERE id = ?', teamId);
  if (!team) return null;
  const answers = new Map((await db.all('SELECT question_id, answer, used_ms FROM quiz_answers WHERE team_id = ?', teamId)).map(row => [row.question_id, row]));
  const results = questions.map(question => {
    const answer = answers.get(question.id), givenAnswer = answer?.answer || '', trimmed = String(givenAnswer).trim();
    const correct = question.type === 'mcq'
      ? trimmed.toUpperCase() === question.answer.toUpperCase()
      : question.accepted.some(item => trimmed.toUpperCase() === item.trim().toUpperCase());
    const correctAnswer = question.type === 'mcq'
      ? `${question.answer}: ${question.options[question.answer.charCodeAt(0) - 65]}`
      : question.accepted.join(' / ');
    return { id: question.id, text: question.text, givenAnswer, correctAnswer, correct, timeSpentMs: answer?.used_ms || 0 };
  });
  const violations = await db.all('SELECT kind, occurred_at, details FROM quiz_violations WHERE team_id = ? ORDER BY occurred_at, id', teamId);
  return {
    team: { teamId: team.id, teamName: team.team_name || '', memberOne: team.member_one || '', memberTwo: team.member_two || '', startedAt: team.started_at, submittedAt: team.submitted_at, submitReason: team.submit_reason, score: team.score, totalTimeMs: team.total_time_ms },
    questions: results, violations
  };
}
function csvCell(value) {
  let text = value == null ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return `"${text.replaceAll('"', '""')}"`;
}

app.use('/api/admin', requireRole('admin'));
app.use('/api/player', requireRole('player'));
app.use('/api/player', asyncRoute(async (req, res, next) => {
  await autoSubmitDue(req.session.principal_id);
  next();
}));

app.post('/api/login/player', loginIpLimiter, loginAccountLimiter, asyncRoute(async (req, res) => {
  const teamId = String(req.body?.teamId || '').trim().toUpperCase();
  const password = String(req.body?.password || '');
  const team = await db.get('SELECT * FROM quiz_teams WHERE id = ?', teamId);
  if (!team || !bcrypt.compareSync(password, team.password_hash)) return fail(res, 401, 'Invalid team ID or password.');
  await db.run('DELETE FROM quiz_sessions WHERE expires_at <= ?', Date.now());
  if (await db.get('SELECT 1 FROM quiz_sessions WHERE role = ? AND principal_id = ?', 'player', teamId)) return fail(res, 409, 'This team is already signed in on another device.');
  try { await issueSession(res, 'player', teamId); }
  catch (error) { if (/unique|constraint/i.test(error.message)) return fail(res, 409, 'This team is already signed in on another device.'); throw error; }
  res.json({ role: 'player', teamId, needsProfile: !team.team_name });
}));
app.post('/api/login/admin', loginIpLimiter, loginAccountLimiter, asyncRoute(async (req, res) => {
  const username = String(req.body?.username || ''), password = String(req.body?.password || '');
  if (username !== process.env.ADMIN_USER || !bcrypt.compareSync(password, adminHash)) return fail(res, 401, 'Invalid admin username or password.');
  await issueSession(res, 'admin', username);
  res.json({ role: 'admin' });
}));
app.post('/api/logout', asyncRoute(async (req, res) => {
  const session = await getSession(req);
  if (session) await db.run('DELETE FROM quiz_sessions WHERE id = ?', session.id);
  res.clearCookie(cookieName, { httpOnly: true, sameSite: 'lax', secure: secureCookie, path: '/' });
  res.json({ ok: true });
}));

app.get('/api/player/me', requireRole('player'), asyncRoute(async (req, res) => {
  res.json({ team: await db.get('SELECT id, team_name, member_one, member_two FROM quiz_teams WHERE id = ?', req.session.principal_id) });
}));
app.post('/api/player/profile', requireRole('player'), asyncRoute(async (req, res) => {
  const name = value => String(value || '').trim().slice(0, 80);
  const values = [name(req.body?.teamName), name(req.body?.memberOne), name(req.body?.memberTwo)];
  if (values.some(value => !value)) return fail(res, 400, 'Enter a team name and both member names.');
  await db.run('UPDATE quiz_teams SET team_name = ?, member_one = ?, member_two = ? WHERE id = ?', ...values, req.session.principal_id);
  res.json({ ok: true });
}));
app.get('/api/player/questions', requireRole('player'), (req, res) => res.json({ questions: safeQuestions() }));
app.get('/api/player/state', requireRole('player'), asyncRoute(async (req, res) => res.json(await playerState(req.session.principal_id))));
app.post('/api/player/start', requireRole('player'), asyncRoute(async (req, res) => {
  const teamId = req.session.principal_id;
  const team = await db.get('SELECT * FROM quiz_teams WHERE id = ?', teamId);
  if (!team.team_name || !team.member_one || !team.member_two) return fail(res, 400, 'Complete your team profile before starting.');
  if (team.submitted_at || team.started_at) return res.json(await playerState(teamId));
  if (!await quizIsOpen()) return fail(res, 409, 'The quiz is not open yet.');
  const now = Date.now();
  await db.batch([
    { sql: 'UPDATE quiz_teams SET started_at = ? WHERE id = ? AND started_at IS NULL', args: [now, teamId] },
    { sql: 'INSERT INTO quiz_question_clock (team_id, question_id, heartbeat_at) VALUES (?, NULL, ?) ON CONFLICT (team_id) DO NOTHING', args: [teamId, now] }
  ]);
  res.json(await playerState(teamId));
}));
app.post('/api/player/heartbeat', requireRole('player'), asyncRoute(async (req, res) => {
  const teamId = req.session.principal_id, questionId = Number(req.body?.questionId);
  const team = await db.get('SELECT started_at, submitted_at FROM quiz_teams WHERE id = ?', teamId);
  if (!team.started_at) return fail(res, 409, 'Start the quiz first.');
  if (team.submitted_at) return res.status(409).json({ error: 'The attempt is submitted.', state: await playerState(teamId) });
  if (!Number.isInteger(questionId) || !questions.some(question => question.id === questionId)) return fail(res, 400, 'Unknown question.');
  const usedMs = await heartbeat(teamId, questionId);
  res.json({ usedMs, locked: usedMs >= QUESTION_MS, deadlineAt: team.started_at + QUIZ_MS, serverTime: Date.now() });
}));
app.put('/api/player/answers/:questionId', requireRole('player'), asyncRoute(async (req, res) => {
  const teamId = req.session.principal_id, questionId = Number(req.params.questionId);
  if (!questions.some(question => question.id === questionId)) return fail(res, 404, 'Unknown question.');
  const team = await db.get('SELECT started_at, submitted_at FROM quiz_teams WHERE id = ?', teamId);
  if (!team.started_at) return fail(res, 409, 'Start the quiz first.');
  if (team.submitted_at) return fail(res, 409, 'The attempt is submitted.');
  const clock = await db.get('SELECT question_id FROM quiz_question_clock WHERE team_id = ?', teamId);
  if (clock?.question_id !== questionId) return fail(res, 409, 'This question is no longer active.');
  const usedMs = await heartbeat(teamId, questionId);
  if (usedMs >= QUESTION_MS) return fail(res, 409, 'This question is locked.');
  await db.run(`INSERT INTO quiz_answers (team_id, question_id, answer, used_ms) VALUES (?, ?, ?, ?)
    ON CONFLICT(team_id, question_id) DO UPDATE SET answer = EXCLUDED.answer`,
  teamId, questionId, String(req.body?.answer ?? '').slice(0, 500), usedMs);
  res.json({ saved: true, usedMs, locked: false });
}));
app.post('/api/player/submit', requireRole('player'), asyncRoute(async (req, res) => {
  const teamId = req.session.principal_id, team = await db.get('SELECT started_at, submitted_at FROM quiz_teams WHERE id = ?', req.session.principal_id);
  if (!team.started_at) return fail(res, 409, 'Start the quiz first.');
  if (!team.submitted_at) await submitAttempt(teamId, 'manual');
  res.json(await playerState(teamId));
}));
app.post('/api/player/proctor-event', requireRole('player'), asyncRoute(async (req, res) => {
  const teamId = req.session.principal_id, reason = String(req.body?.reason || '');
  if (!['tab_switch', 'fullscreen_exit', 'page_closed'].includes(reason)) return fail(res, 400, 'Unknown proctor event.');
  const team = await db.get('SELECT started_at, submitted_at FROM quiz_teams WHERE id = ?', teamId);
  if (!team.started_at) return fail(res, 409, 'Start the quiz first.');
  if (!team.submitted_at) {
    const now = Date.now();
    await db.run('INSERT INTO quiz_violations (team_id, kind, occurred_at) VALUES (?, ?, ?)', teamId, reason, now);
    await submitAttempt(teamId, reason, now);
  }
  res.json(await playerState(teamId));
}));

app.post('/api/admin/teams', requireRole('admin'), asyncRoute(async (req, res) => {
  const count = Number(req.body?.count);
  if (!Number.isInteger(count) || count < 1 || count > 200) return fail(res, 400, 'Choose a team count from 1 to 200.');
  const next = Number((await db.get("SELECT value FROM quiz_config WHERE key = 'next_team_number'"))?.value || 1);
  const created = [], operations = [];
  for (let i = 0; i < count; i++) {
    const teamId = `T${String(next + i).padStart(2, '0')}`;
    const password = crypto.randomBytes(5).toString('base64url').replace(/[-_]/g, 'A').slice(0, 6).toUpperCase();
    created.push({ teamId, password });
    operations.push({ sql: 'INSERT INTO quiz_teams (id, password_hash) VALUES (?, ?)', args: [teamId, bcrypt.hashSync(password, 10)] });
  }
  operations.push({ sql: "INSERT INTO quiz_config (key, value) VALUES ('next_team_number', ?) ON CONFLICT(key) DO UPDATE SET value = EXCLUDED.value", args: [String(next + count)] });
  try { await db.batch(operations); } catch { return fail(res, 409, 'Team ID conflict; retry generation.'); }
  res.status(201).json({ teams: created });
}));
app.get('/api/admin/teams', requireRole('admin'), asyncRoute(async (req, res) => {
  res.json({ teams: await db.all('SELECT id, team_name, member_one, member_two FROM quiz_teams ORDER BY length(id), id') });
}));
app.get('/api/admin/questions', requireRole('admin'), (req, res) => res.json({ questions }));
app.get('/api/admin/status', requireRole('admin'), asyncRoute(async (req, res) => res.json({ open: await quizIsOpen() })));
app.post('/api/admin/status', requireRole('admin'), asyncRoute(async (req, res) => {
  if (typeof req.body?.open !== 'boolean') return fail(res, 400, 'Provide open as true or false.');
  await db.run("UPDATE quiz_config SET value = ? WHERE key = 'quiz_open'", String(req.body.open));
  res.json({ open: await quizIsOpen() });
}));
app.get('/api/admin/leaderboard', requireRole('admin'), asyncRoute(async (req, res) => res.json({ teams: await leaderboardRows() })));
app.get('/api/admin/results/:teamId', requireRole('admin'), asyncRoute(async (req, res) => {
  const result = await resultDetails(req.params.teamId);
  if (!result) return fail(res, 404, 'Team not found.');
  res.json(result);
}));
app.get('/api/admin/results.csv', requireRole('admin'), asyncRoute(async (req, res) => {
  const fields = ['team_id', 'team_name', 'member_one', 'member_two', 'question_id', 'question_text', 'given_answer', 'correct_answer', 'is_correct', 'time_spent_ms', 'status', 'submit_reason', 'started_at', 'submitted_at', 'violations'];
  const lines = [fields.map(csvCell).join(',')];
  for (const team of await leaderboardRows()) {
    const details = await resultDetails(team.teamId);
    const violationText = details.violations.map(v => `${new Date(v.occurred_at).toISOString()} ${v.kind}${v.details ? ` (${v.details})` : ''}`).join(' | ');
    for (const question of details.questions) lines.push([
      team.teamId, team.teamName, team.memberOne, team.memberTwo, question.id, question.text, question.givenAnswer,
      question.correctAnswer, question.correct, question.timeSpentMs, team.status, team.submitReason,
      details.team.startedAt, details.team.submittedAt, violationText
    ].map(csvCell).join(','));
  }
  res.type('text/csv; charset=utf-8').set('Content-Disposition', 'attachment; filename="protocol-quiz-results.csv"').send(lines.join('\r\n'));
}));
app.post('/api/admin/teams/:teamId/force-submit', requireRole('admin'), asyncRoute(async (req, res) => {
  const teamId = req.params.teamId, team = await db.get('SELECT started_at, submitted_at FROM quiz_teams WHERE id = ?', req.params.teamId);
  if (!team) return fail(res, 404, 'Team not found.');
  if (!team.started_at) return fail(res, 409, 'This team has not started an attempt.');
  if (!team.submitted_at) {
    const now = Date.now();
    await autoSubmitDue(teamId, now);
    if (!(await db.get('SELECT submitted_at FROM quiz_teams WHERE id = ?', teamId)).submitted_at) {
      await db.run('INSERT INTO quiz_violations (team_id, kind, occurred_at) VALUES (?, ?, ?)', teamId, 'admin_forced', now);
      await submitAttempt(teamId, 'admin_forced', now);
    }
  }
  res.json({ ok: true, result: await resultDetails(teamId) });
}));
app.post('/api/admin/teams/:teamId/reset', requireRole('admin'), asyncRoute(async (req, res) => {
  const teamId = req.params.teamId;
  if (!await db.get('SELECT 1 FROM quiz_teams WHERE id = ?', teamId)) return fail(res, 404, 'Team not found.');
  await db.batch([
    { sql: 'DELETE FROM quiz_answers WHERE team_id = ?', args: [teamId] },
    { sql: 'DELETE FROM quiz_violations WHERE team_id = ?', args: [teamId] },
    { sql: 'DELETE FROM quiz_question_clock WHERE team_id = ?', args: [teamId] },
    { sql: 'UPDATE quiz_teams SET started_at = NULL, submitted_at = NULL, submit_reason = NULL, score = NULL, total_time_ms = NULL WHERE id = ?', args: [teamId] }
  ]);
  res.json({ ok: true });
}));

app.use('/api/admin', (req, res) => fail(res, 404, 'Not found.'));
app.use('/api/player', (req, res) => fail(res, 404, 'Not found.'));
app.get('/', (req, res) => res.sendFile(path.join(__dirname, 'public', 'login.html')));
app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ error: 'Internal server error.' });
});

async function loadR2Api() {
  const r2AppPath = path.join(__dirname, 'apps', 'api', 'dist', 'app.js');
  if (process.env.DB_PATH || !process.env.DATABASE_URL || !process.env.REDIS_URL || !fs.existsSync(r2AppPath)) {
    return null;
  }
  const { buildApp } = await import('./apps/api/dist/app.js');
  const r2App = await buildApp();
  await r2App.ready();
  return r2App;
}

if (!process.env.VERCEL) {
  Promise.all([databaseReady, loadR2Api()]).then(([, r2App]) => {
    const server = http.createServer((req, res) => {
      if (r2App && (req.url === '/api/r2' || req.url.startsWith('/api/r2/') || req.url.startsWith('/api/r2?'))) {
        req.url = req.url.slice('/api/r2'.length) || '/';
        if (req.url.startsWith('?')) req.url = `/${req.url}`;
        return r2App.routing(req, res);
      }
      return app(req, res);
    });

    server.listen(PORT, '0.0.0.0', () => {
      const interfaces = Object.values(os.networkInterfaces()).flat();
      const lan = interfaces.find(item => item && item.family === 'IPv4' && !item.internal)?.address;
      console.log(`Unified portal listening on http://0.0.0.0:${PORT}`);
      if (r2App) console.log(`Round 2 (NexaCorp) API mounted at /api/r2 and UI at /r2`);
      if (lan) console.log(`LAN URL: http://${lan}:${PORT}`);
    });
    const deadlineJob = setInterval(() => {
      db.all('SELECT id FROM quiz_teams WHERE started_at IS NOT NULL AND submitted_at IS NULL')
        .then(teams => Promise.all(teams.map(team => autoSubmitDue(team.id))))
        .catch(error => console.error('Deadline check failed:', error.message));
    }, 5000);
    deadlineJob.unref();
    server.on('close', () => {
      db.close().catch(error => console.error('Database close failed:', error.message));
      if (r2App) r2App.close().catch(error => console.error('R2 API close failed:', error.message));
    });
  }).catch(error => { console.error('Server initialization failed:', error); process.exit(1); });
}

module.exports = app;
