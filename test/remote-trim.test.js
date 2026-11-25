import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

// Runs the hosted store's trimming against a real SQLite (Node's built-in one, where this Node has it).
let DatabaseSync = null;
try {
  DatabaseSync = createRequire(import.meta.url)("node:sqlite").DatabaseSync;
} catch {
  DatabaseSync = null;
}
const skip = DatabaseSync ? false : "node:sqlite is not available in this Node";

// Cloudflare's sql.exec(query, ...params) returns a cursor with toArray(); this adapter gives the same shape.
function adapter(db) {
  return { exec: (q, ...p) => { const st = db.prepare(q); return /^\s*(select|pragma)/i.test(q) ? { toArray: () => st.all(...p) } : (st.run(...p), { toArray: () => [] }); } };
}

test("trim: removes lines older than 90 days, keeps recent ones and old rows with no timestamp, caps a log at 20,000 lines", { skip }, async () => {
  const { trim, KEEP_DAYS, MAX_LINES } = await import("../remote/store.js");
  const db = new DatabaseSync(":memory:");
  const sql = adapter(db);
  db.exec("CREATE TABLE log (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, line TEXT NOT NULL, ts INTEGER)");
  const now = Date.UTC(2026, 10, 25);
  const day = 86_400_000;
  const ins = db.prepare("INSERT INTO log (name, line, ts) VALUES (?, ?, ?)");
  ins.run("a", "old", now - (KEEP_DAYS + 1) * day);
  ins.run("a", "recent", now - 1 * day);
  ins.run("a", "no-timestamp", null);
  ins.run("b", "other-log-recent", now);
  trim(sql, now);
  const lines = (n) => db.prepare("SELECT line FROM log WHERE name = ? ORDER BY id").all(n).map((r) => r.line);
  assert.deepEqual(lines("a"), ["recent", "no-timestamp"]);
  assert.deepEqual(lines("b"), ["other-log-recent"]);

  db.exec("BEGIN");
  for (let i = 0; i < MAX_LINES + 50; i++) ins.run("big", `l${i}`, now);
  db.exec("COMMIT");
  trim(sql, now);
  const big = lines("big");
  assert.equal(big.length, MAX_LINES);
  assert.equal(big.at(-1), `l${MAX_LINES + 49}`, "the newest line survives");
  assert.equal(big[0], "l50", "the oldest 50 went");
  assert.deepEqual(lines("b"), ["other-log-recent"], "another log is untouched");
});
