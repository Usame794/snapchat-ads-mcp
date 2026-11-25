// Per-user storage for the change log and the audit log, in the user's own Durable Object database (SQLite).
// The tools ask for a log by name. Names start with "<user id>/", and the id is chosen by the server, never by the caller, so
// one user's name can only ever reach that user's database. Several users can share one running Worker; this registry tells
// each name which database it belongs to.
const databases = new Map();

// How much history one user keeps. The 24-hour spending limit only needs the last day; undo and the history card need the recent
// changes. Anything older than 90 days goes, and no single log may hold more than 20,000 lines (the oldest go first).
export const KEEP_DAYS = 90;
export const MAX_LINES = 20_000;
const TRIM_EVERY = 200; // look at the size once in this many writes
let writes = 0;

function ensureColumns(sql) {
  const cols = sql.exec("PRAGMA table_info(log)").toArray().map((c) => c.name);
  if (!cols.includes("ts")) sql.exec("ALTER TABLE log ADD COLUMN ts INTEGER");
}

export function trim(sql, now = Date.now()) {
  sql.exec("DELETE FROM log WHERE ts IS NOT NULL AND ts < ?", now - KEEP_DAYS * 86_400_000);
  for (const { name } of sql.exec("SELECT name FROM log GROUP BY name HAVING COUNT(*) > ?", MAX_LINES).toArray()) {
    sql.exec("DELETE FROM log WHERE name = ? AND id <= (SELECT id FROM log WHERE name = ? ORDER BY id DESC LIMIT 1 OFFSET ?)", name, name, MAX_LINES);
  }
}

export function registerUserDatabase(userId, sql) {
  if (!/^[A-Za-z0-9_-]{8,128}$/.test(userId)) throw new Error("Invalid user id");
  sql.exec("CREATE TABLE IF NOT EXISTS log (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, line TEXT NOT NULL)");
  ensureColumns(sql);
  sql.exec("CREATE INDEX IF NOT EXISTS log_name ON log (name, id)");
  databases.set(userId, sql);
  trim(sql);
}

function route(name) {
  const slash = String(name).indexOf("/");
  const sql = slash > 0 ? databases.get(name.slice(0, slash)) : undefined;
  if (!sql) throw Object.assign(new Error(`No storage for ${name}`), { code: "ENOSTORE" });
  return { sql, key: name.slice(slash + 1) };
}

export const userStorage = {
  append(name, line) {
    const { sql, key } = route(name);
    sql.exec("INSERT INTO log (name, line, ts) VALUES (?, ?, ?)", key, line, Date.now());
    if (++writes % TRIM_EVERY === 0) trim(sql);
  },
  read(name) {
    const { sql, key } = route(name);
    const rows = sql.exec("SELECT line FROM log WHERE name = ? ORDER BY id", key).toArray();
    return rows.length ? rows.map((r) => r.line).join("") : null;
  },
  stamp(name) {
    const { sql, key } = route(name);
    const r = sql.exec("SELECT COUNT(*) AS n, COALESCE(SUM(LENGTH(line)), 0) AS size, COALESCE(MAX(id), 0) AS last FROM log WHERE name = ?", key).one();
    return r.n ? { size: r.size, mtimeMs: r.last } : null;
  },
};
