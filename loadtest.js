const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');
const crypto = require('node:crypto');
const { once } = require('node:events');
const { performance } = require('node:perf_hooks');

const questionBank = JSON.parse(fs.readFileSync(path.join(__dirname, 'data', 'questions.json'), 'utf8'));
const playerCount = 50;
const requestLatencies = [];
const workflowLatencies = [];
const errors = [];

function percentile(values, fraction) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil(fraction * sorted.length) - 1)];
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const port = probe.address().port;
      probe.close(error => error ? reject(error) : resolve(port));
    });
  });
}

async function waitForServer(baseUrl, child, stderr) {
  const expires = Date.now() + 30000;
  while (Date.now() < expires) {
    if (child.exitCode !== null) throw new Error(`Test server exited early. ${stderr()}`);
    try {
      const response = await fetch(`${baseUrl}/`, { signal: AbortSignal.timeout(1000) });
      if (response.ok) return;
    } catch {}
    await new Promise(resolve => setTimeout(resolve, 150));
  }
  throw new Error(`Test server did not start. ${stderr()}`);
}

async function requestJSON(baseUrl, route, { method = 'GET', body, cookie, measure = false } = {}) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (cookie) headers.Cookie = cookie;
  const started = performance.now();
  let response;
  try {
    response = await fetch(`${baseUrl}${route}`, {
      method, headers, body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(15000)
    });
  } finally {
    if (measure) requestLatencies.push(performance.now() - started);
  }
  const text = await response.text();
  let data = {};
  try { data = text ? JSON.parse(text) : {}; } catch { data = { error: text.slice(0, 200) }; }
  if (!response.ok) throw new Error(`${method} ${route} returned ${response.status}: ${data.error || 'request failed'}`);
  return { data, response };
}

async function runPlayer(baseUrl, credential) {
  const workflowStart = performance.now();
  try {
    const login = await requestJSON(baseUrl, '/api/login/player', {
      method: 'POST', body: { teamId: credential.teamId, password: credential.password }, measure: true
    });
    const cookie = login.response.headers.get('set-cookie')?.split(';', 1)[0];
    if (!cookie) throw new Error('Player login did not return a session cookie.');
    await requestJSON(baseUrl, '/api/player/profile', {
      method: 'POST', cookie,
      body: { teamName: `Load Test ${credential.teamId}`, memberOne: 'Load Test A', memberTwo: 'Load Test B' }, measure: true
    });
    await requestJSON(baseUrl, '/api/player/start', { method: 'POST', cookie, measure: true });
    for (const question of questionBank) {
      await requestJSON(baseUrl, '/api/player/heartbeat', {
        method: 'POST', cookie, body: { questionId: question.id }, measure: true
      });
      const answer = question.type === 'mcq' ? question.answer : question.accepted[0];
      await requestJSON(baseUrl, `/api/player/answers/${question.id}`, {
        method: 'PUT', cookie, body: { answer }, measure: true
      });
    }
    const submitted = await requestJSON(baseUrl, '/api/player/submit', { method: 'POST', cookie, measure: true });
    if (submitted.data.result !== 'You answered 10 out of 10 correctly.') {
      throw new Error(`Unexpected result for ${credential.teamId}: ${submitted.data.result || 'missing result'}`);
    }
    return { ok: true, teamId: credential.teamId };
  } catch (error) {
    errors.push({ teamId: credential.teamId, message: error.message });
    return { ok: false, teamId: credential.teamId };
  } finally {
    workflowLatencies.push(performance.now() - workflowStart);
  }
}

async function main() {
  const tempRoot = path.resolve(os.tmpdir());
  const tempDir = await fs.promises.mkdtemp(path.join(tempRoot, 'protocol-quiz-loadtest-'));
  const resolvedTempDir = path.resolve(tempDir);
  if (!resolvedTempDir.startsWith(`${tempRoot}${path.sep}`)) throw new Error('Refusing to use an unexpected temporary directory.');
  const dbPath = path.join(resolvedTempDir, 'quiz.sqlite');
  const port = await getFreePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const adminUser = process.env.ADMIN_USER?.length >= 8 ? process.env.ADMIN_USER : 'loadtest-admin';
  const adminPassword = process.env.ADMIN_PASSWORD?.length >= 8 ? process.env.ADMIN_PASSWORD : crypto.randomBytes(18).toString('base64url');
  const sessionSecret = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('base64url');
  const serverEnv = { ...process.env, ADMIN_USER: adminUser, ADMIN_PASSWORD: adminPassword, SESSION_SECRET: sessionSecret, PORT: String(port), DB_PATH: dbPath };
  delete serverEnv.VERCEL;
  delete serverEnv.TURSO_DATABASE_URL;
  delete serverEnv.TURSO_AUTH_TOKEN;
  let stderrText = '';
  const server = spawn(process.execPath, [path.join(__dirname, 'server.js')], {
    cwd: __dirname,
    env: serverEnv,
    stdio: ['ignore', 'ignore', 'pipe']
  });
  server.stderr.setEncoding('utf8');
  server.stderr.on('data', chunk => { stderrText = (stderrText + chunk).slice(-3000); });

  try {
    await waitForServer(baseUrl, server, () => stderrText);
    const adminLogin = await requestJSON(baseUrl, '/api/login/admin', {
      method: 'POST', body: { username: adminUser, password: adminPassword }
    });
    const adminCookie = adminLogin.response.headers.get('set-cookie')?.split(';', 1)[0];
    if (!adminCookie) throw new Error('Admin login did not return a session cookie.');
    await requestJSON(baseUrl, '/api/admin/status', { method: 'POST', cookie: adminCookie, body: { open: true } });
    const generated = await requestJSON(baseUrl, '/api/admin/teams', {
      method: 'POST', cookie: adminCookie, body: { count: playerCount }
    });
    if (generated.data.teams?.length !== playerCount) throw new Error('The server did not generate 50 load-test teams.');

    const playerResults = await Promise.all(generated.data.teams.map(team => runPlayer(baseUrl, team)));
    const leaderboard = await requestJSON(baseUrl, '/api/admin/leaderboard', { cookie: adminCookie });
    const testTeams = leaderboard.data.teams.filter(team => team.teamName.startsWith('Load Test '));
    const failedResults = testTeams.filter(team => team.status !== 'submitted' || team.score !== 10 || team.submitReason !== 'manual');
    for (const team of failedResults) errors.push({ teamId: team.teamId, message: `Leaderboard result was ${team.status}, score ${team.score}, reason ${team.submitReason}.` });

    console.log(`Players completed: ${playerResults.filter(result => result.ok).length}/${playerCount}`);
    console.log(`Measured player API requests: ${requestLatencies.length}`);
    console.log(`p95 request latency: ${percentile(requestLatencies, 0.95).toFixed(1)} ms`);
    console.log(`p95 end-to-end player workflow: ${percentile(workflowLatencies, 0.95).toFixed(1)} ms`);
    console.log(`Errors: ${errors.length}`);
    for (const error of errors.slice(0, 10)) console.log(`- ${error.teamId}: ${error.message}`);
    if (errors.length) process.exitCode = 1;
  } finally {
    try {
      const adminLogin = await requestJSON(baseUrl, '/api/login/admin', {
        method: 'POST', body: { username: adminUser, password: adminPassword }
      });
      const cookie = adminLogin.response.headers.get('set-cookie')?.split(';', 1)[0];
      if (cookie) await requestJSON(baseUrl, '/api/admin/status', { method: 'POST', cookie, body: { open: false } });
    } catch {}
    if (server.exitCode === null) {
      server.kill('SIGTERM');
      await Promise.race([once(server, 'exit'), new Promise(resolve => setTimeout(resolve, 2000))]);
    }
    await fs.promises.rm(resolvedTempDir, { recursive: true, force: true });
  }
}

main().catch(error => {
  console.error(`Load test failed: ${error.message}`);
  process.exitCode = 1;
});
