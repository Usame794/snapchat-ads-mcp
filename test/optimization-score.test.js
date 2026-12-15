// The optimization score: this server's own 0 to 100 health score, built from existing checks. Pure scoring is tested with plain data;
// the tool is also run end to end against the fake Snap.
import test from "node:test";
import assert from "node:assert/strict";
import { CATEGORIES, scoreAccount } from "../src/score.js";
import { setup } from "./helpers/harness.js";

const NOW = new Date("2026-12-15T12:00:00Z");
const camp = (id, status = "ACTIVE") => ({ id, name: `Campaign ${id}`, status });
const squad = (id, o = {}) => ({ id, name: `Squad ${id}`, status: "ACTIVE", campaign_id: "c1", optimization_goal: "PIXEL_PURCHASE", pixel_id: "px1", daily_budget_micro: 20e6, targeting: { segments: [{ operation: "EXCLUDE", segment_id: ["buyers"] }] }, ...o });
const ad = (id, ad_squad_id, o = {}) => ({ id, ad_squad_id, status: "ACTIVE", review_status: "APPROVED", ...o });
const row = (id, o = {}) => ({ id, name: `Squad ${id}`, spend: 100, purchases: 10, purchase_value: 400, roas: 4, impressions: 50000, swipe_rate_pct: 0.4, frequency: 2, ...o });
const base = () => ({ campaigns: [camp("c1")], squads: [squad("s1"), squad("s2")], ads: [ad("a1", "s1"), ad("a2", "s1"), ad("a3", "s2"), ad("a4", "s2")], rows: [row("s1"), row("s2")], pixelP1: 0, thresholds: {}, now: NOW });

test("a healthy account scores 100 and every area is good", () => {
  const r = scoreAccount(base());
  assert.equal(r.score, 100);
  assert.equal(r.grade, "Excellent");
  assert.equal(r.areas_judged, CATEGORIES.length);
  assert.ok(r.categories.every((c) => c.status === "good"));
  assert.deepEqual(r.top_actions, []);
  assert.match(r.summary, /Nothing to fix/);
});

test("a weak account loses points where it should, names the squads and the tool that fixes each", () => {
  const w = base();
  w.squads = [squad("s1", { targeting: {} }), squad("s2")];
  w.rows = [row("s1", { frequency: 7, roas: 0.5, swipe_rate_pct: 0.05 }), row("s2")];
  w.ads = [ad("a1", "s1"), ad("a3", "s2"), ad("a4", "s2")];
  const r = scoreAccount(w);
  assert.ok(r.score < 90 && r.score > 30, `score ${r.score}`);
  const by = Object.fromEntries(r.categories.map((c) => [c.key, c]));
  assert.equal(by.exclusion.squads[0].id, "s1");
  assert.deepEqual(by.exclusion.fix.tools, ["snap_list_segments", "snap_exclude_segments"]);
  assert.equal(by.frequency.squads[0].id, "s1");
  assert.match(by.frequency.squads[0].why, /frequency 7/);
  assert.equal(by.efficiency.squads[0].id, "s1");
  assert.equal(by.variety.squads[0].id, "s1");
  assert.equal(by.engagement.squads[0].id, "s1");
  assert.equal(by.delivery.status, "good");
  assert.ok(r.top_actions.length >= 1 && r.top_actions.length <= 3);
  const gains = r.top_actions.map((a) => a.points_to_gain);
  assert.deepEqual(gains, [...gains].sort((a, b) => b - a), "biggest gain first");
  for (const a of r.top_actions) assert.ok(a.tools.length && a.do);
});

test("areas that do not apply are left out and the rest still add up to 100", () => {
  const w = base();
  w.squads = [squad("s1", { optimization_goal: "IMPRESSIONS", pixel_id: undefined })];
  w.rows = [row("s1", { purchases: 0, purchase_value: 0, roas: null })];
  w.ads = [ad("a1", "s1"), ad("a2", "s1")];
  const r = scoreAccount(w);
  const na = r.categories.filter((c) => c.status === "not_applicable").map((c) => c.key);
  assert.deepEqual(na.sort(), ["efficiency", "exclusion", "tracking"]);
  assert.equal(Math.round(r.categories.reduce((n, c) => n + c.max, 0)), 100);
  assert.equal(r.score, 100);
  assert.equal(r.areas_judged, 4);
});

test("with few areas judged the summary says the score is rough", () => {
  const r = scoreAccount({ ...base(), squads: [squad("s1", { optimization_goal: "IMPRESSIONS", pixel_id: undefined })], rows: [], ads: [ad("a1", "s1")] });
  assert.ok(r.areas_judged < 4);
  assert.match(r.summary, /rough/);
});

test("an ACTIVE ad squad under a paused campaign is not counted against the score", () => {
  const w = base();
  w.campaigns = [camp("c1"), camp("c2", "PAUSED")];
  w.squads = [...w.squads, squad("s9", { campaign_id: "c2" })];
  const r = scoreAccount(w);
  assert.equal(r.score, 100);
  assert.equal(r.ignored_under_paused_campaigns, 1);
  assert.match(r.categories[0].detail, /1 more sit under paused campaigns/);
});

test("an ad squad that cannot deliver costs points and says why", () => {
  const w = base();
  w.ads = [ad("a1", "s1"), ad("a2", "s1")]; // s2 has no ads
  const r = scoreAccount(w);
  const d = r.categories.find((c) => c.key === "delivery");
  assert.equal(d.status, "needs_attention");
  assert.equal(d.squads[0].id, "s2");
  assert.match(d.squads[0].why, /no ads/);
  assert.ok(d.points < d.max);
});

test("top-priority pixel issues lower the tracking points; an unreadable pixel is not judged; a squad with no pixel costs points under delivery", () => {
  const good = scoreAccount(base()).categories.find((c) => c.key === "tracking");
  const bad = scoreAccount({ ...base(), pixelP1: 3, pixelChecked: "px1" }).categories.find((c) => c.key === "tracking");
  assert.ok(bad.points < good.points);
  assert.match(bad.detail, /3 top-priority issue/);
  assert.deepEqual(bad.fix.tools, ["snap_pixel_health", "snap_capi_status"]);
  const unknown = scoreAccount({ ...base(), pixelP1: null }).categories.find((c) => c.key === "tracking");
  assert.equal(unknown.status, "not_applicable");
  assert.match(unknown.detail, /could not be read/);
  const w = base();
  w.squads = [squad("s1", { pixel_id: undefined }), squad("s2")];
  const r = scoreAccount(w);
  const d = r.categories.find((c) => c.key === "delivery");
  assert.equal(d.squads[0].id, "s1");
  assert.match(d.squads[0].why, /no pixel is attached/);
});

test("ROAS credit is spend-weighted: the big squad counts more than the small one", () => {
  const w = base();
  w.rows = [row("s1", { spend: 900, roas: 1 }), row("s2", { spend: 100, roas: 5 })];
  const heavy = scoreAccount(w).categories.find((c) => c.key === "efficiency");
  w.rows = [row("s1", { spend: 100, roas: 1 }), row("s2", { spend: 900, roas: 5 })];
  const light = scoreAccount(w).categories.find((c) => c.key === "efficiency");
  assert.ok(heavy.points < light.points);
  assert.ok(light.points < light.max);
});

test("no ACTIVE ad squad: no score, and no invented number", () => {
  const r = scoreAccount({ ...base(), squads: [squad("s1", { status: "PAUSED" })] });
  assert.equal(r.score, null);
  assert.deepEqual(r.categories, []);
  assert.match(r.summary, /nothing to score/);
});

test("the tool runs end to end, is read-only, and says it is not Snap's score", async () => {
  const t = await setup();
  const tool = (await t.client.listTools()).tools.find((x) => x.name === "snap_optimization_score");
  assert.equal(tool.annotations.readOnlyHint, true);
  assert.equal(tool.inputSchema.properties.confirm, undefined);
  const r = (await t.raw("snap_optimization_score", {})).structuredContent;
  assert.equal(typeof r.score, "number");
  assert.ok(r.score >= 0 && r.score <= 100);
  assert.ok(Array.isArray(r.categories) && r.categories.length === CATEGORIES.length);
  assert.match(r.note, /not a score from Snap/);
  assert.equal(t.writes().length, 0, "nothing is sent to Snap");
  const bad = await t.client.callTool({ name: "snap_optimization_score", arguments: { days: 99 } });
  assert.equal(bad.isError, true);
});
