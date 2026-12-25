import test from "node:test";
import assert from "node:assert/strict";
import { breakdownReport, summarizeRow, totalsOf } from "../src/report.js";
import { boardData } from "../src/dashboard.js";

const LEAD_STATS = { spend: 100_000_000, native_leads: 20, conversion_sign_ups: 4, impressions: 1000 };

test("lead results are read and priced; a sales report is unchanged", () => {
  const t = totalsOf([LEAD_STATS]);
  assert.deepEqual([t.total_leads, t.total_cost_per_lead, t.total_sign_ups, t.total_cost_per_sign_up], [20, 5, 4, 25]);
  assert.equal(summarizeRow("a", "1", LEAD_STATS).cost_per_lead, 5);
  const sales = summarizeRow("a", "1", { spend: 100_000_000, conversion_purchases: 2 });
  assert.ok(!("leads" in sales) && !("sign_ups" in sales));
  assert.ok(!("total_leads" in totalsOf([{ spend: 1 }])));
});

test("the breakdown report asks Snap for the lead fields and returns them", async () => {
  let asked;
  const client = {
    request: async (_m, _p, { query }) => { asked = query.fields.split(","); return { total_stats: [{ total_stat: { breakdown_stats: { adsquad: [{ id: "s1", stats: LEAD_STATS }] } } }] }; },
    listChildren: async () => [{ id: "s1", name: "Leads KSA" }],
  };
  const r = await breakdownReport(client, { entity: "campaign", id: "c", breakdown: "adsquad", start_time: "2026-12-01T00:00:00+00:00", end_time: "2026-12-08T00:00:00+00:00" });
  assert.ok(asked.includes("native_leads") && asked.includes("conversion_sign_ups"));
  assert.deepEqual([r.total_leads, r.rows[0].leads, r.rows[0].cost_per_lead], [20, 20, 5]);
});

test("a lead campaign is not flagged for having no purchases", async () => {
  const client = {
    listPaged: async (path) => ({ complete: true, items: path.endsWith("campaigns") ? [{ id: "c1", name: "Leads", status: "ACTIVE" }] : [] }),
    request: async () => ({ total_stats: [{ total_stat: { breakdown_stats: { campaign: [{ id: "c1", stats: LEAD_STATS }] } } }] }),
  };
  const b = await boardData(client, { adAccountId: "a" });
  assert.deepEqual([b.items[0].flag, b.items[0].leads, b.items[0].cost_per_lead], [null, 20, 5]);
});
