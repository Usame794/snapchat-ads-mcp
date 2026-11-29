import test from "node:test";
import assert from "node:assert/strict";
import { boardData, cachedDashboard, dashboardData } from "../src/dashboard.js";
import { statsClient } from "./helpers/stats-client.js";

const NOW = new Date("2026-11-21T10:00:00Z");

test("dashboard: totals, daily rows and pacing come from the account's numbers", async () => {
  const d = await dashboardData(statsClient(), { adAccountId: "acc", days: 7, currency: "USD", now: NOW });
  assert.equal(d.totals.spend, 280, "10+20+...+70");
  assert.equal(d.totals.purchases, 28);
  assert.equal(d.totals.roas, 3, "value is 3x spend");
  assert.equal(d.totals.cpa, 10);
  assert.equal(d.daily.length, 7);
  assert.deepEqual(d.daily[0], { date: "2026-11-14", spend: 10, purchases: 1, roas: 3 });
  assert.equal(d.range.days, 7);
  assert.equal(d.pacing.active_squads, 1);
  assert.equal(d.pacing.active_daily_budgets_total, 25);
  assert.match(d.summary, /spend 280 USD, 28 purchases, ROAS 3/);
  assert.equal(d.warnings, undefined);
});

test("dashboard: the period must be 1 to 30 whole days", async () => {
  for (const bad of [0, 31, 1.5, "7"]) await assert.rejects(dashboardData(statsClient(), { adAccountId: "acc", days: bad, now: NOW }), /days must be/);
});

test("dashboard: when pacing cannot be read the rest is still shown, with a warning", async () => {
  const c = statsClient();
  const base = c.request.bind(c);
  c.request = async (m, p, o) => {
    if (o?.query?.breakdown === "adsquad") throw new Error("boom");
    return base(m, p, o);
  };
  const d = await dashboardData(c, { adAccountId: "acc", days: 7, now: NOW });
  assert.equal(d.pacing, null);
  assert.match(d.warnings[0], /Pacing could not be read/);
  assert.equal(d.totals.spend, 280);
});

test("board: campaigns with 7-day spend, ROAS and active budgets, active ones first", async () => {
  const d = await boardData(statsClient(), { adAccountId: "acc", currency: "USD", now: NOW });
  assert.equal(d.total_campaigns, 2);
  assert.deepEqual(d.campaigns.map((c) => [c.id, c.status, c.spend_7d, c.roas_7d, c.active_daily_budget]), [["c1", "ACTIVE", 70, 3, 25], ["c2", "PAUSED", 0, null, null]]);
  assert.match(d.summary, /2 campaigns \(1 active\)/);
  const only = await boardData(statsClient(), { adAccountId: "acc", status: "PAUSED", now: NOW });
  assert.deepEqual(only.campaigns.map((c) => c.id), ["c2"]);
  const cut = await boardData(statsClient(), { adAccountId: "acc", limit: 1, now: NOW });
  assert.equal(cut.has_more, true);
  assert.equal(cut.campaigns.length, 1);
});

test("board: a failed spend query leaves the list usable, with a warning", async () => {
  const c = statsClient();
  const base = c.request.bind(c);
  c.request = async (m, p, o) => {
    if (o?.query?.breakdown === "campaign") throw new Error("nope");
    return base(m, p, o);
  };
  const d = await boardData(c, { adAccountId: "acc", now: NOW });
  assert.equal(d.campaigns.length, 2);
  assert.match(d.warnings[0], /Spend could not be read/);
});

test("dashboard cache: the same question inside the time is answered without asking Snapchat again", async () => {
  const cache = new Map();
  let calls = 0;
  const load = async () => ({ n: ++calls });
  assert.deepEqual(await cachedDashboard(cache, "k", 120, load, { now: 1_000 }), { n: 1 });
  assert.deepEqual(await cachedDashboard(cache, "k", 120, load, { now: 60_000 }), { n: 1 }, "still fresh");
  assert.deepEqual(await cachedDashboard(cache, "k", 120, load, { now: 122_000 }), { n: 2 }, "older than 2 minutes: asked again");
  assert.equal(calls, 2);
});

test("dashboard cache: another account, period, time zone or currency is never answered from someone else's entry", async () => {
  const cache = new Map();
  let calls = 0;
  const load = async () => ({ n: ++calls });
  for (const k of [JSON.stringify(["a1", 7, "+00:00", "USD"]), JSON.stringify(["a2", 7, "+00:00", "USD"]), JSON.stringify(["a1", 30, "+00:00", "USD"]), JSON.stringify(["a1", 7, "+02:00", "USD"]), JSON.stringify(["a1", 7, "+00:00", "EUR"])]) await cachedDashboard(cache, k, 120, load, { now: 1 });
  assert.equal(calls, 5, "five different questions, five answers");
});

test("dashboard cache: a failure is not kept, 0 switches it off, and it never grows without limit", async () => {
  const cache = new Map();
  await assert.rejects(cachedDashboard(cache, "k", 120, async () => { throw new Error("boom"); }), /boom/);
  assert.equal(cache.size, 0);
  let calls = 0;
  const load = async () => ({ n: ++calls });
  await cachedDashboard(cache, "k", 0, load);
  await cachedDashboard(cache, "k", 0, load);
  assert.equal(calls, 2, "0 seconds = no caching");
  assert.equal(cache.size, 0);
  for (let i = 0; i < 30; i++) await cachedDashboard(cache, `k${i}`, 120, load, { now: 1, maxEntries: 20 });
  assert.equal(cache.size, 20, "oldest entries are dropped");
});

test("dashboard tool: asking twice (same account and period) reads Snapchat once; another period reads again", async () => {
  const { registerTools } = await import("../src/tools.js");
  const { McpServer } = await import("@modelcontextprotocol/sdk/server/mcp.js");
  const { Client } = await import("@modelcontextprotocol/sdk/client/index.js");
  const { InMemoryTransport } = await import("@modelcontextprotocol/sdk/inMemory.js");
  const c = statsClient();
  let calls = 0;
  const base = c.request.bind(c);
  c.request = async (m, p, o) => { calls++; return base(m, p, o); };
  const server = new McpServer({ name: "t", version: "1" });
  registerTools(server, c, { SNAP_AD_ACCOUNT_ID: "acc", SNAP_LIMITS: "off", SNAP_TOOLSETS: "all" });
  const client = new Client({ name: "c", version: "1" });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(a), client.connect(b)]);
  const ask = (days) => client.callTool({ name: "snap_dashboard", arguments: { days } });
  const first = await ask(7);
  const afterFirst = calls;
  assert.ok(afterFirst > 0);
  const second = await ask(7);
  assert.equal(calls, afterFirst, "second answer came from the cache");
  assert.deepEqual(second.structuredContent ?? second.content, first.structuredContent ?? first.content);
  await ask(30);
  assert.ok(calls > afterFirst, "another period is a new question");
  await client.close();
});
