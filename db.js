const fs = require('node:fs');
const path = require('node:path');

let sqlite = null;
let remote = null;
let initialization;

const schema = [
  `CREATE TABLE IF NOT EXISTS teams (
    id TEXT PRIMARY KEY, password_hash TEXT NOT NULL, team_name TEXT, member_one TEXT, member_two TEXT,
    started_at INTEGER, submitted_at INTEGER, submit_reason TEXT, score INTEGER, total_time_ms INTEGER)`,
  `CREATE TABLE IF NOT EXISTS answers (
    team_id TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE, question_id INTEGER NOT NULL,
    answer TEXT, used_ms INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (team_id, question_id))`,
  `CREATE TABLE IF NOT EXISTS question_clock (
    team_id TEXT PRIMARY KEY REFERENCES teams(id) ON DELETE CASCADE, question_id INTEGER, heartbeat_at INTEGER)`,
  `CREATE TABLE IF NOT EXISTS violations (
    id INTEGER PRIMARY KEY AUTOINCREMENT, team_id TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
    kind TEXT NOT NULL, occurred_at INTEGER NOT NULL, details TEXT)`,
  `CREATE TABLE IF NOT EXISTS config (key TEXT PRIMARY KEY, value TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS sessions (
    id INTEGER PRIMARY KEY AUTOINCREMENT, role TEXT NOT NULL CHECK(role IN ('admin', 'player')),
    principal_id TEXT NOT NULL, token_hash TEXT NOT NULL UNIQUE, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL)`,
  'CREATE INDEX IF NOT EXISTS sessions_principal ON sessions(role, principal_id)',
  "CREATE UNIQUE INDEX IF NOT EXISTS sessions_one_active_player ON sessions(principal_id) WHERE role = 'player'",
  'CREATE INDEX IF NOT EXISTS violations_team ON violations(team_id, occurred_at)',
  "INSERT OR IGNORE INTO config (key, value) VALUES ('quiz_open', 'false')"
];

function normalizeRows(result) {
  const columns = result.columns || [];
  return result.rows.map(row => {
    if (typeof row.toJSON === 'function') return row.toJSON();
    if (Array.isArray(row)) return Object.fromEntries(columns.map((column, i) => [column, row[i]]));
    return Object.fromEntries(columns.map(column => [column, row[column]]));
  });
}

async function init() {
  if (initialization) return initialization;
  initialization = (async () => {
    if (process.env.TURSO_DATABASE_URL) {
      if (!process.env.TURSO_AUTH_TOKEN) throw new Error('TURSO_AUTH_TOKEN is required when TURSO_DATABASE_URL is set.');
      const { createClient } = require('@libsql/client');
      remote = createClient({ url: process.env.TURSO_DATABASE_URL, authToken: process.env.TURSO_AUTH_TOKEN });
      await remote.batch(schema.map(sql => ({ sql })), 'write');
      return;
    }
    const Database = require('better-sqlite3');
    const dataDir = path.join(__dirname, 'data');
    const dbPath = process.env.DB_PATH || path.join(dataDir, 'quiz.sqlite');
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    sqlite = new Database(dbPath);
    sqlite.pragma('journal_mode = WAL');
    sqlite.pragma('foreign_keys = ON');
    sqlite.exec(schema.join(';'));
  })();
  return initialization;
}

async function run(sql, ...args) {
  await init();
  if (remote) return remote.execute({ sql, args });
  return sqlite.prepare(sql).run(...args);
}
async function get(sql, ...args) {
  await init();
  if (remote) return normalizeRows(await remote.execute({ sql, args }))[0];
  return sqlite.prepare(sql).get(...args);
}
async function all(sql, ...args) {
  await init();
  if (remote) return normalizeRows(await remote.execute({ sql, args }));
  return sqlite.prepare(sql).all(...args);
}
async function batch(operations) {
  await init();
  if (remote) return remote.batch(operations.map(item => ({ sql: item.sql, args: item.args || [] })), 'write');
  const apply = sqlite.transaction(() => operations.map(item => sqlite.prepare(item.sql).run(...(item.args || []))));
  return apply();
}
async function close() {
  if (sqlite?.open) sqlite.close();
  if (remote) await remote.close();
}

module.exports = { init, run, get, all, batch, close };
