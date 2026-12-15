// Change impact: the days after a change against the same number of days before it. Judging is tested with plain numbers; the
// reader is run against a stand-in client and a real log file; the tool is also run end to end against the fake Snap.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { changeImpact, judgeImpact } from "../src/impact.js";
import { setup } from "./helpers/harness.js";

const NOW = new Date("2026-12-15T12:00:00Z");
const m = (o = {}) => ({ days: 3, spend: 90, spend_per_day: 30, purchases: 9, roas: 3, cpa: 10, impressions: 30000, swipe_rate_pct: 0.5, ...o });

test("ROAS decides when there are enough purchases", () => {
  assert.equal(judgeImpact(m(), m({ roas: 4 })).verdict, "better");
  assert.equal(judgeImpact(m(), m({ roas: 2 })).verdict, "worse");
  assert.equal(judgeImpact(m(), m({ roas: 3.2 })).verdict, "no_clear_change");
  assert.equal(judgeImpact(m(), m({ roas: 4 })).basis, "ROAS");
});

test("with few purchases it falls back to the swipe rate, and with too little of both it says so", () => {
  const few = { purchases: 1, roas: 5, cpa: 5 };
  assert.equal(judgeImpact(m(few), m({ ...few, swipe_rate_pct: 0.8 })).basis, "Swipe rate");
  assert.equal(judgeImpact(m(few), m({ ...few, swipe_rate_pct: 0.8 })).verdict, "better");
  const tiny = { purchases: 0, roas: 0, cpa: null, impressions: 200 };
  assert.equal(judgeImpact(m(tiny), m(tiny)).verdict, "not_enough_data");
});

test("no spend before, no spend after, a stop, and a pause are not judged as better or worse", () => {
  assert.equal(judgeImpact(m({ spend: 0, spend_per_day: 0 }), m()).verdict, "no_before_data");
  assert.equal(judgeImpact(m(), m({ spend: 0, spend_per_day: 0 })).verdict, "stopped");
  assert.equal(judgeImpact(m({ spend: 0, spend_per_day: 0 }), m({ spend: 0, spend_per_day: 0 })).verdict, "no_data");
  const p = judgeImpact(m(), m({ spend: 0, spend_per_day: 0 }), { paused: true });
  assert.equal(p.verdict, "paused");
  assert.match(p.headline, /30 a day to 0 a day/);
});

// One log file with changes; a stand-in client that answers the daily stats of one entity.
function world(entries, dayStats) {
  const dir = mkdtempSync(join(tmpdir(), "impact-"));
  const logFile = join(dir, "changes.log.jsonl");
  writeFileSync(logFile, entries.map((e) => JSON.stringify(e)).join("\n") + "\n");
  const calls = [];
  const client = {
    calls,
    async request(method, path, { query }) {
      calls.push({ path, query });
      const timeseries = Object.entries(dayStats).map(([d, s]) => ({ start_time: `${d}T00:00:00.000+00:00`, end_time: `${d}T23:59:59.000+00:00`, stats: s }));
      return { timeseries_stats: [{ timeseries_stat: { timeseries } }] };
    },
    async getEntity() {
      return { name: "Looked-up name" };
    },
  };
  return { client, logFile, calls };
}
const day = (spend, purchases, value, impressions = 10000, swipes = 50) => ({ spend: spend * 1e6, conversion_purchases: purchases, conversion_purchases_value: value * 1e6, impressions, swipes });
const budgetChange = { at: "2026-12-10T10:00:00.000Z", entity: "adsquad", id: "s1", name: "Squad One", change: "daily budget 10 -> 20 (+100%)", patch: { daily_budget_micro: 20e6 }, before: { daily_budget_micro: 10e6 }, after: { daily_budget_micro: 20e6 } };
const stats = {
  "2026-12-07": day(10, 2, 20), "2026-12-08": day(10, 2, 20), "2026-12-09": day(10, 2, 20),
  "2026-12-10": day(500, 0, 0), // the change day: must be left out
  "2026-12-11": day(20, 4, 100), "2026-12-12": day(20, 4, 100), "2026-12-13": day(20, 4, 100),
};

test("it compares three full days before with three after and leaves the change day out", async () => {
  const w = world([budgetChange], stats);
  const r = await changeImpact(w.client, { logFile: w.logFile, offset: "+00:00", now: NOW });
  assert.equal(w.calls.length, 1, "one stats call per change");
  assert.equal(w.calls[0].path, "/adsquads/s1/stats");
  assert.equal(w.calls[0].query.granularity, "DAY");
  assert.equal(w.calls[0].query.start_time, "2026-12-07T00:00:00+00:00");
  assert.equal(w.calls[0].query.end_time, "2026-12-14T00:00:00+00:00");
  const i = r.items[0];
  assert.equal(i.before.spend, 30);
  assert.equal(i.after.spend, 60);
  assert.equal(i.windows.left_out, "2026-12-10");
  assert.equal(i.deltas.spend_per_day_pct, 100);
  assert.equal(i.before.roas, 2);
  assert.equal(i.after.roas, 5);
  assert.equal(i.verdict, "better");
  assert.deepEqual(i.fields, ["daily budget"]);
  assert.match(r.note, /does not prove/);
});

test("a change made yesterday is too early, and no request is made", async () => {
  const w = world([{ ...budgetChange, at: "2026-12-14T09:00:00.000Z" }], stats);
  const r = await changeImpact(w.client, { logFile: w.logFile, offset: "+00:00", now: NOW });
  assert.equal(r.items[0].verdict, "too_early");
  assert.equal(r.items[0].check_again_on, "2026-12-16");
  assert.equal(w.calls.length, 0);
});

test("with only one full day after, it compares one day with one day", async () => {
  const w = world([{ ...budgetChange, at: "2026-12-13T09:00:00.000Z" }], { "2026-12-12": day(10, 2, 20), "2026-12-13": day(99, 0, 0), "2026-12-14": day(20, 4, 100) });
  const r = await changeImpact(w.client, { logFile: w.logFile, offset: "+00:00", now: NOW });
  assert.equal(r.items[0].windows.days, 1);
  assert.equal(r.items[0].before.spend, 10);
  assert.equal(r.items[0].after.spend, 20);
});

test("other changes to the same item in the same period are listed with a warning", async () => {
  const other = { ...budgetChange, at: "2026-12-12T08:00:00.000Z", change: "bid 5 -> 6", patch: { bid_micro: 6e6 }, before: { bid_micro: 5e6 } };
  const w = world([budgetChange, other], stats);
  const r = await changeImpact(w.client, { logFile: w.logFile, offset: "+00:00", now: NOW, id: "s1", limit: 1 });
  // newest first: the bid change is measured, and the budget change is its confounder
  assert.equal(r.items[0].change, "bid 5 -> 6");
  assert.equal(r.items[0].other_changes[0].change, "daily budget 10 -> 20 (+100%)");
  assert.match(r.items[0].warning, /Other changes/);
});

test("a name change is not a change that moves numbers; a pause is reported as a pause", async () => {
  const rename = { ...budgetChange, at: "2026-12-11T08:00:00.000Z", change: 'renamed to "X"', patch: { name: "X" }, before: { name: "Y" } };
  const pause = { ...budgetChange, at: "2026-12-10T08:00:00.000Z", change: "status ACTIVE -> PAUSED", patch: { status: "PAUSED" }, before: { status: "ACTIVE" } };
  const w = world([pause, rename], { ...stats, "2026-12-11": day(0, 0, 0), "2026-12-12": day(0, 0, 0), "2026-12-13": day(0, 0, 0) });
  const r = await changeImpact(w.client, { logFile: w.logFile, offset: "+00:00", now: NOW });
  assert.equal(r.items.length, 1, "the rename is skipped");
  assert.equal(r.items[0].verdict, "paused");
});

test("a change made in Ads Manager can be given by id and date", async () => {
  const w = world([], stats);
  const r = await changeImpact(w.client, { logFile: w.logFile, offset: "+00:00", now: NOW, id: "ad9", entity: "ad", changed_on: "2026-12-10", what: "new headline" });
  assert.equal(w.calls[0].path, "/ads/ad9/stats");
  assert.equal(r.items[0].change, "new headline");
  assert.equal(r.items[0].name, "Looked-up name");
  assert.equal(r.items[0].verdict, "better");
  await assert.rejects(() => changeImpact(w.client, { logFile: w.logFile, offset: "+00:00", now: NOW, id: "ad9", entity: "ad", changed_on: "2026-12-15" }), /before today/);
  await assert.rejects(() => changeImpact(w.client, { logFile: w.logFile, offset: "+00:00", now: NOW, changed_on: "2026-12-10" }), /needs the id/);
});

test("nothing logged gives a plain answer, not an error", async () => {
  const w = world([], stats);
  const r = await changeImpact(w.client, { logFile: w.logFile, offset: "+00:00", now: NOW });
  assert.deepEqual(r.items, []);
  assert.match(r.summary, /No changes made through this server/);
});

test("the tool runs end to end and is read-only", async () => {
  const t = await setup();
  const tool = (await t.client.listTools()).tools.find((x) => x.name === "snap_change_impact");
  assert.equal(tool.annotations.readOnlyHint, true);
  assert.equal(tool.inputSchema.properties.confirm, undefined);
  const r = (await t.raw("snap_change_impact", {})).structuredContent;
  assert.deepEqual(r.items, []);
  assert.equal(t.writes().length, 0);
  const bad = await t.client.callTool({ name: "snap_change_impact", arguments: { days: 99 } });
  assert.equal(bad.isError, true);
});
