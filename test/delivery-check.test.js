import test from "node:test";
import assert from "node:assert/strict";
import { deliveryCheck, judgeDelivery } from "../src/audit.js";

const NOW = new Date("2026-11-25T12:30:00Z");
const camp = (o = {}) => ({ id: "c1", name: "Camp", status: "ACTIVE", ...o });
const squad = (o = {}) => ({ id: "s1", name: "Squad", status: "ACTIVE", campaign_id: "c1", daily_budget_micro: 50e6, optimization_goal: "SWIPES", ...o });
const ad = (o = {}) => ({ id: "a1", ad_squad_id: "s1", status: "ACTIVE", review_status: "APPROVED", ...o });
const judge = (o = {}) => judgeDelivery({ squad: squad(), campaign: camp(), ads: [ad()], now: NOW, impressions: 0, spend: 0, ...o });
const codes = (r) => r.findings.map((f) => f.code);

test("delivery: a paused campaign explains it, and is blocking", () => {
  const r = judge({ campaign: camp({ status: "PAUSED" }) });
  assert.equal(r.verdict, "BLOCKED");
  assert.ok(codes(r).includes("PARENT_NOT_ACTIVE"));
  assert.match(r.findings[0].detail, /Camp.* is PAUSED/);
});

test("delivery: schedules that have not started or have ended, on the squad or the campaign", () => {
  assert.ok(codes(judge({ squad: squad({ start_time: "2026-12-01T00:00:00Z" }) })).includes("NOT_STARTED"));
  assert.ok(codes(judge({ squad: squad({ end_time: "2026-11-01T00:00:00Z" }) })).includes("ENDED"));
  assert.ok(codes(judge({ campaign: camp({ start_time: "2026-12-01T00:00:00Z" }) })).includes("PARENT_NOT_STARTED"));
  assert.ok(codes(judge({ campaign: camp({ end_time: "2026-11-01T00:00:00Z" }) })).includes("PARENT_ENDED"));
});

test("delivery: no ads, no active ads, and ads that are not approved (with Snap's reasons)", () => {
  assert.ok(codes(judge({ ads: [] })).includes("NO_ADS"));
  assert.ok(codes(judge({ ads: [ad({ status: "PAUSED" })] })).includes("NO_ACTIVE_ADS"));
  const r = judge({ ads: [ad({ review_status: "REJECTED", review_status_reasons: ["Misleading claim"] })] });
  assert.ok(codes(r).includes("ADS_NOT_APPROVED"));
  assert.match(r.findings.find((f) => f.code === "ADS_NOT_APPROVED").detail, /Misleading claim/);
  const some = judge({ ads: [ad(), ad({ id: "a2", review_status: "PENDING" })] });
  assert.ok(codes(some).includes("SOME_ADS_NOT_APPROVED") && !some.findings.find((f) => f.code === "SOME_ADS_NOT_APPROVED").blocking);
});

test("delivery: no budget and a pixel goal without a pixel", () => {
  assert.ok(codes(judge({ squad: squad({ daily_budget_micro: undefined }) })).includes("NO_BUDGET"));
  assert.ok(codes(judge({ squad: squad({ optimization_goal: "PIXEL_PURCHASE" }) })).includes("NO_PIXEL"));
  assert.ok(!codes(judge({ squad: squad({ optimization_goal: "PIXEL_PURCHASE", pixel_id: "p1" }) })).includes("NO_PIXEL"));
});

test("delivery: nothing structural and no impressions says so honestly, with next checks, and passes Snap's own status through", () => {
  const r = judge({ squad: squad({ delivery_status: ["INVALID_AUDIENCE"], targeting_reach_status: "LOW" }) });
  assert.equal(r.verdict, "NO_DELIVERY_NO_CLEAR_CAUSE");
  assert.deepEqual(r.snap_says, { delivery_status: ["INVALID_AUDIENCE"], targeting_reach_status: "LOW" });
  assert.ok(r.next_checks.length >= 1);
});

test("delivery: a squad that shows impressions is DELIVERING even if a minor warning exists", () => {
  const r = judge({ impressions: 1200, spend: 14.5, ads: [ad(), ad({ id: "a2", review_status: "PENDING" })] });
  assert.equal(r.verdict, "DELIVERING");
  assert.ok(!r.next_checks);
});

// A tiny fake Snapchat for the whole check.
function fakeClient({ account = { status: "ACTIVE" }, campaigns = [camp()], squads = [squad()], ads = [ad()], stats = { s1: { impressions: 0, spend: 0 } } } = {}) {
  const calls = [];
  return {
    calls,
    async request(method, path) {
      calls.push(`${method} ${path}`);
      if (/^\/adaccounts\/[^/]+$/.test(path)) return { adaccounts: [{ adaccount: account }] };
      if (path.endsWith("/campaigns")) return { campaigns: campaigns.map((c) => ({ campaign: c })) };
      if (path.endsWith("/adsquads")) return { adsquads: squads.map((c) => ({ adsquad: c })) };
      if (path.endsWith("/ads")) return { ads: ads.map((c) => ({ ad: c })) };
      const m = /^\/adsquads\/([^/]+)\/stats$/.exec(path);
      if (m) return { total_stats: [{ total_stat: { stats: stats[m[1]] ?? {} } }] };
      throw new Error(`unexpected ${path}`);
    },
  };
}

test("deliveryCheck: checks only ACTIVE squads, reads only, and summarises", async () => {
  const c = fakeClient({
    campaigns: [camp(), camp({ id: "c2", name: "Paused camp", status: "PAUSED" })],
    squads: [squad(), squad({ id: "s2", name: "Under paused", campaign_id: "c2" }), squad({ id: "s3", name: "Paused squad", status: "PAUSED" })],
    ads: [ad(), ad({ id: "a2", ad_squad_id: "s2" })],
    stats: { s1: { impressions: 900, spend: 12e6 }, s2: { impressions: 0, spend: 0 } },
  });
  const r = await deliveryCheck(c, { adAccountId: "acc", now: NOW });
  assert.equal(r.checked, 2);
  assert.deepEqual(r.summary, { delivering: 1, blocked: 1, no_clear_cause: 0, unknown: 0 });
  assert.equal(r.adsquads.find((s) => s.adsquad_id === "s1").spend, 12);
  assert.ok(c.calls.every((x) => x.startsWith("GET ")), "never writes");
  assert.equal(r.window.start_time, "2026-11-22T12:00:00+00:00");
});

test("deliveryCheck: an inactive ad account is reported on every squad, a missing squad id is an error", async () => {
  const r = await deliveryCheck(fakeClient({ account: { status: "DISABLED" } }), { adAccountId: "acc", now: NOW });
  assert.equal(r.ad_account_status, "DISABLED");
  assert.equal(r.adsquads[0].verdict, "BLOCKED");
  assert.ok(r.adsquads[0].findings.some((f) => f.code === "ACCOUNT_NOT_ACTIVE"));
  await assert.rejects(deliveryCheck(fakeClient(), { adAccountId: "acc", adsquadId: "nope", now: NOW }), /not in this ad account/);
});

test("deliveryCheck: a failed stats read is reported and does not look like zero delivery", async () => {
  const c = fakeClient();
  const orig = c.request.bind(c);
  c.request = async (m, p, o) => (p.endsWith("/stats") ? Promise.reject(new Error("stats down")) : orig(m, p, o));
  const r = await deliveryCheck(c, { adAccountId: "acc", now: NOW });
  assert.match(r.adsquads[0].stats_note, /could not read delivery numbers/);
  assert.equal(r.adsquads[0].verdict, "UNKNOWN_DELIVERY", "unreadable numbers are not called no delivery");
});

test("delivery: blocked now wins even if it delivered recently; unreadable numbers are unknown, not no-delivery", () => {
  assert.equal(judge({ campaign: camp({ status: "PAUSED" }), impressions: 5000, spend: 60 }).verdict, "BLOCKED");
  assert.equal(judge({ impressions: null }).verdict, "UNKNOWN_DELIVERY");
});

test("deliveryCheck: numbers are not requested for squads that are blocked anyway (saves Snapchat requests)", async () => {
  const c = fakeClient({
    campaigns: [camp({ status: "PAUSED" })],
    squads: [squad(), squad({ id: "s2", name: "Two" }), squad({ id: "s3", name: "Three" })],
    ads: [ad(), ad({ id: "a2", ad_squad_id: "s2" }), ad({ id: "a3", ad_squad_id: "s3" })],
  });
  const r = await deliveryCheck(c, { adAccountId: "acc", now: NOW });
  assert.equal(r.summary.blocked, 3);
  assert.equal(c.calls.filter((x) => x.endsWith("/stats")).length, 0);
  assert.match(r.adsquads[0].recent_delivery, /blocked right now/);
});

test("deliveryCheck: a cut-off ads list never produces a false 'no ads': squads are asked directly, and unconfirmed ones are not blocked for it", async () => {
  const filler = Array.from({ length: 200 }, (_, i) => ad({ id: `f${i}`, ad_squad_id: "other" }));
  const c = fakeClient({ squads: [squad({ id: "s1" }), squad({ id: "s2", name: "Two" })], ads: [], stats: { s1: { impressions: 10, spend: 1e6 }, s2: { impressions: 10, spend: 1e6 } } });
  const orig = c.request.bind(c);
  c.request = async (m, p, o) => {
    if (/\/adaccounts\/[^/]+\/ads$/.test(p)) {
      c.calls.push(`${m} ${p}`);
      return { ads: filler.map((a) => ({ ad: a })), paging: { next_link: "https://x/ads?cursor=more" } }; // never ends: the list is always cut short
    }
    if (p === "/adsquads/s1/ads") { c.calls.push(`${m} ${p}`); return { ads: [{ ad: ad({ id: "real", ad_squad_id: "s1" }) }] }; } // it does have an ad
    if (p === "/adsquads/s2/ads") { c.calls.push(`${m} ${p}`); throw new Error("rate limited"); } // cannot be confirmed
    return orig(m, p, o);
  };
  const r = await deliveryCheck(c, { adAccountId: "acc", now: NOW });
  assert.ok(r.ads_list_note);
  const s1 = r.adsquads.find((x) => x.adsquad_id === "s1");
  const s2 = r.adsquads.find((x) => x.adsquad_id === "s2");
  assert.ok(!s1.findings.some((f) => f.code === "NO_ADS"), "its ad was found by asking directly");
  assert.ok(!s2.findings.some((f) => f.code === "NO_ADS" && f.blocking), "an unconfirmed squad is not blamed for having no ads");
  assert.ok(s2.findings.some((f) => f.code === "ADS_NOT_VERIFIED" && !f.blocking));
});
