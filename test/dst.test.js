import test from "node:test";
import assert from "node:assert/strict";
import { shiftIso } from "../src/fatigue.js";
import { localClock } from "../src/insights.js";
import { offsetAtMidnight, runWithZone, useZone } from "../src/zone.js";
import { dashboardData } from "../src/dashboard.js";

test("zone: the offset in force at local midnight, either side of a clock change", () => {
  assert.equal(offsetAtMidnight("America/Los_Angeles", 2026, 10, 31), "-07:00"); // still summer time
  assert.equal(offsetAtMidnight("America/Los_Angeles", 2026, 11, 2), "-08:00"); // after the change on 1 Nov 2026
  assert.equal(offsetAtMidnight("Europe/Berlin", 2026, 10, 24), "+02:00");
  assert.equal(offsetAtMidnight("Europe/Berlin", 2026, 10, 27), "+01:00");
  assert.equal(offsetAtMidnight("Asia/Riyadh", 2026, 11, 2), "+03:00");
  assert.equal(offsetAtMidnight(null, 2026, 11, 2), null);
});

test("shiftIso: without a zone it behaves exactly as before; with one, a window crossing the change still starts at local midnight", () => {
  assert.equal(shiftIso("2026-11-03T00:00:00-08:00", -7 * 86_400_000), "2026-10-27T00:00:00-08:00", "no zone: unchanged behaviour");
  runWithZone(() => {
    useZone("America/Los_Angeles");
    assert.equal(shiftIso("2026-11-03T00:00:00-08:00", -7 * 86_400_000), "2026-10-27T00:00:00-07:00");
    assert.equal(shiftIso("2026-10-27T00:00:00-07:00", 7 * 86_400_000), "2026-11-03T00:00:00-08:00");
    assert.equal(shiftIso("2026-11-03T00:00:00-08:00", -86_400_000), "2026-11-02T00:00:00-08:00");
    assert.equal(shiftIso("2026-11-03T05:00:00-08:00", -3_600_000), "2026-11-03T04:00:00-08:00", "hours are not touched");
  });
  runWithZone(() => {
    useZone("Asia/Riyadh");
    assert.equal(shiftIso("2026-11-26T00:00:00+03:00", -7 * 86_400_000), "2026-11-19T00:00:00+03:00", "a zone without clock changes is unaffected");
  });
});

test("localClock: the first of the month starts at that day's own offset", () => {
  runWithZone(() => {
    useZone("America/Los_Angeles");
    const c = localClock(new Date("2026-11-10T20:00:00Z"), "-08:00");
    assert.equal(c.monthStart, "2026-11-01T00:00:00-07:00", "1 Nov 2026 00:00 is still summer time (the change happens at 2 am)");
    assert.equal(c.todayStart, "2026-11-10T00:00:00-08:00");
  });
});

test("dashboard: every request Snap would receive starts at a local midnight with the right offset across a clock change", async () => {
  const seen = [];
  const client = {
    async request(method, path, opts) { seen.push(opts?.query); return { total_stats: [], timeseries_stats: [], request_status: "SUCCESS", adaccounts: [{ adaccount: { id: "a", currency: "USD" } }] }; },
    async listPaged() { return { items: [], complete: true }; },
  };
  await runWithZone(async () => {
    useZone("America/Los_Angeles");
    await dashboardData(client, { adAccountId: "a", offset: "-08:00", days: 7, currency: "USD", now: new Date("2026-11-03T20:00:00Z") }).catch(() => {});
  });
  const times = seen.flatMap((q) => [q?.start_time, q?.end_time]).filter(Boolean);
  assert.ok(times.length >= 2, "the dashboard asked for stats");
  assert.ok(times.some((t) => /2026-10-27T00:00:00.*-07:00/.test(t)), `start is Oct 27 in summer time: ${times.join(" | ")}`);
  assert.ok(times.every((t) => /T00:00:00/.test(t)), "every boundary is a local midnight");
});
