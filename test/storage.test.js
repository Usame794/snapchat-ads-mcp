import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { useStorage, fileStorage } from "../src/storage.js";
import { auditIntent, auditResult, safetyEntries, readLogStrict } from "../src/audit-log.js";
import { logChange, readLog } from "../src/changes.js";

// A store that lives in memory, like a hosted database would: no files anywhere.
function memoryStorage() {
  const data = new Map();
  let n = 0;
  return {
    data,
    append: (name, line) => { data.set(name, (data.get(name) ?? "") + line); n++; },
    read: (name) => data.get(name) ?? null,
    stamp: (name) => (data.has(name) ? { size: data.get(name).length, mtimeMs: n } : null),
  };
}
afterEach(() => useStorage(fileStorage));

test("storage: the audit and change logs run on an in-memory store", () => {
  const mem = memoryStorage();
  useStorage(mem);
  const id = auditIntent("user-1/log", { tool: "snap_set_status", account: "acc", targets: ["c1"], params: { status: "ACTIVE" }, preview: {}, addedDailyBudget: 40 });
  assert.equal(auditResult("user-1/log", { event_id: id, tool: "snap_set_status", account: "acc", targets: ["c1"], ok: true, result: {} }).logged, true);
  assert.equal(readLogStrict("user-1/log").length, 2);
  assert.ok(safetyEntries("user-1/log").some((e) => e.added_daily_budget === 40));
  logChange({ tool: "t", ok: true }, "user-1/changes");
  assert.equal(readLog(5, "user-1/changes").length, 1);
});

test("storage: two users with different names never see each other's log", () => {
  useStorage(memoryStorage());
  auditIntent("user-a/log", { tool: "t", account: "a", params: {}, preview: {}, addedDailyBudget: 99 });
  assert.equal(readLogStrict("user-b/log").length, 0);
  assert.ok(!safetyEntries("user-b/log").some((e) => e.added_daily_budget === 99));
});

test("storage: a store that cannot write stops the operation before it runs", () => {
  const mem = memoryStorage();
  mem.append = () => { throw Object.assign(new Error("disk full"), { code: "EFULL" }); };
  useStorage(mem);
  assert.throws(() => auditIntent("x", { tool: "snap_set_status", account: "a", params: {}, preview: {} }), /refusing to run snap_set_status/);
});

test("storage: a store that cannot be read refuses changes that depend on it, a damaged line too", () => {
  const mem = memoryStorage();
  useStorage(mem);
  mem.read = () => { throw Object.assign(new Error("boom"), { code: "EIO" }); };
  assert.throws(() => readLogStrict("x"), /refusing changes that depend on it/);
  mem.read = () => "{not json}\n";
  assert.throws(() => readLogStrict("x"), /damaged/);
});

test("storage: a store missing a function is rejected", () => {
  assert.throws(() => useStorage({ append() {}, read() {} }), /stamp\(\)/);
});
