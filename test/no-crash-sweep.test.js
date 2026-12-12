// A sweep over EVERY tool through the real SnapClient (only the network is faked), once with empty lists and once with rows.
// It looks for bugs of the "Cannot read properties of undefined" kind: a tool that crashes inside our own code instead of answering
// or giving a plain error. Tests with hand-made fake clients cannot find those, because the fake hides the real client.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { registerTools } from "../src/tools.js";
import { ENTITIES, SnapClient } from "../src/snap.js";

const json = (o) => new Response(JSON.stringify(o), { status: 200, headers: { "content-type": "application/json" } });
const ACCOUNT = { id: "acc1", name: "Acct", currency: "USD", timezone: "Asia/Riyadh", organization_id: "org1", status: "ACTIVE", funding_source_ids: [] };

function fakeFetch(withRows) {
  const row = (e) => ({ sub_request_status: "SUCCESS", [e.singular]: { id: "id1", name: "N1", status: "ACTIVE", campaign_id: "c1", ad_squad_id: "s1", ad_account_id: "acc1", organization_id: "org1", daily_budget_micro: 10e6, bid_micro: 2e6, start_time: "2026-11-01T00:00:00.000Z", created_at: "2026-11-01T00:00:00.000Z", updated_at: "2026-11-02T00:00:00.000Z", type: "SNAP_ADS", child_ad_type: "REMOTE_WEBPAGE", review_status: "APPROVED", optimization_goal: "PIXEL_PURCHASE", pixel_id: "px1", media_status: "READY", targeting: { geos: [{ country_code: "us" }] }, top_snap_media_id: "m1" } });
  const stats = { impressions: 1000, swipes: 10, spend: 5e6, conversion_purchases: 2, conversion_purchases_value: 40e6 };
  return async (url) => {
    const u = String(url);
    if (u.includes("access_token")) return json({ access_token: "tok", expires_in: 3600 });
    const path = new URL(u).pathname.replace(/^\/v1/, "");
    if (/^\/adaccounts\/[^/]+$/.test(path)) return json({ request_status: "SUCCESS", adaccounts: [{ sub_request_status: "SUCCESS", adaccount: ACCOUNT }] });
    if (path === "/me") return json({ request_status: "SUCCESS", me: { email: "a@b.com", member_status: "ACTIVE" } });
    const lists = Object.fromEntries(Object.values(ENTITIES).map((e) => [e.plural, withRows ? [row(e), row(e)] : []]));
    return json({
      request_status: "SUCCESS",
      ...lists,
      total_stats: withRows ? [{ sub_request_status: "SUCCESS", total_stat: { id: "id1", type: "CAMPAIGN", granularity: "TOTAL", stats } }] : [],
      timeseries_stats: withRows ? [{ sub_request_status: "SUCCESS", timeseries_stat: { id: "id1", type: "CAMPAIGN", granularity: "DAY", timeseries: [{ start_time: "2026-11-01T00:00:00.000+00:00", end_time: "2026-11-02T00:00:00.000+00:00", stats }] } }] : [],
      lifetime_stats: [],
    });
  };
}

// Plausible arguments for tools whose inputs cannot be guessed from their schema (mutually exclusive or conditional parameters).
const ID = "abc123";
const ARGS = {
  snap_set_status: { entity: "campaign", id: ID, status: "PAUSED" },
  snap_rename: { entity: "campaign", id: ID, new_name: "New name" },
  snap_set_daily_budget: { entity: "adsquad", id: ID, daily_budget: 12 },
  snap_set_bid: { adsquad_id: ID, bid: 3 },
  snap_set_schedule: { entity: "campaign", id: ID, start_time: "2026-12-01T00:00:00+00:00" },
  snap_set_targeting: { adsquad_id: ID, countries: ["us"] },
  snap_exclude_segments: { adsquad_id: ID, segment_ids: [ID] },
  snap_set_frequency_cap: { adsquad_id: ID, count: 3, every: 1, unit: "DAYS" },
  snap_set_bid_strategy: { adsquad_id: ID, strategy: "LOWEST_COST_WITH_MAX_BID", bid: 3 },
  snap_set_placement: { adsquad_id: ID, mode: "AUTOMATIC" },
  snap_create_campaign: { name: "Test campaign", objective: "SALES" },
  snap_create_adsquad: { campaign_id: ID, name: "Test squad", daily_budget: 25, bid: 3, pixel_id: ID, countries: ["us"], goal: "PIXEL_PURCHASE" },
  snap_create_creative: { media_id: ID, name: "Test creative", headline: "Hello", url: "https://example.com", profile_id: ID },
  snap_create_ad: { creative_id: ID, adsquad_id: ID, name: "Test ad", ad_type: "REMOTE_WEBPAGE" },
  snap_copy_campaign: { campaign_id: ID, new_name: "Copy of campaign" },
  snap_copy_adsquad: { adsquad_id: ID, target_campaign_id: ID, new_name: "Copy of squad" },
  snap_clone_ad: { ad_id: ID, target_adsquad_ids: [ID] },
  snap_clone_creative: { creative_id: ID, name: "Cloned creative" },
  snap_report: { entity: "campaign", id: ID, start_time: "2026-11-01", end_time: "2026-11-02" },
  snap_get_stats: { entity: "campaign", id: ID, start_time: "2026-11-01", end_time: "2026-11-02" },
  snap_delete: { entity: "campaign", id: ID, confirm_name: "N1" },
  snap_audience_size: { countries: ["us"] },
  snap_targeting_options: { kind: "interests", country: "us" },
  snap_pixel_health: { pixel_id: ID },
  snap_capi_status: { pixel_id: ID },
  snap_create_lookalike: { seed_segment_id: ID, name: "Lookalike test", countries: ["us"] },
  snap_create_pixel_audience: { name: "Pixel audience", events: ["PURCHASE"], pixel_id: ID },
  snap_create_product_set: { catalog_id: ID, name: "Set", filter: { AVAILABILITY: { EQ: "IN_STOCK" } } },
  snap_ad_preview: { ad_id: ID },
  snap_creative_compare: { entity: "campaign", id: ID, start_time: "2026-11-01T00:00:00+00:00", end_time: "2026-11-08T00:00:00+00:00" },
  snap_account_details: { what: "invoices" },
  snap_upload_media_from_url: { url: "https://cdn.example.com/a.mp4" },
  snap_create_story_creative: { name: "Story", headline: "Hi", creative_ids: [ID, "def456"], profile_id: ID },
};
const dummy = (schema = {}, key = "") => {
  if (schema.enum) return schema.enum[0];
  if (schema.anyOf) return dummy(schema.anyOf.find((s) => s.type !== "null") ?? schema.anyOf[0], key);
  switch (schema.type) {
    case "string": return schema.pattern || /(^|_)ids?$/.test(key) ? ID : schema.format === "uri" ? "https://example.com" : /date/.test(key) ? "2026-11-01" : "test name";
    case "integer": case "number": return schema.minimum ?? (schema.exclusiveMinimum != null ? schema.exclusiveMinimum + 1 : 1);
    case "boolean": return false;
    case "array": return schema.minItems ? [dummy(schema.items ?? { type: "string" }, key)] : [];
    default: return "x";
  }
};
const BAD = /Cannot read propert|is not a function|is not iterable|is not defined|\(reading '|TypeError|ReferenceError|Cannot destructure|\[object Object\]|\bNaN\b|\bundefined\b/;

async function sweep(withRows, hosted = false) {
  const env = { SNAP_CLIENT_ID: "x", SNAP_CLIENT_SECRET: "y", SNAP_REFRESH_TOKEN: "z", SNAP_AD_ACCOUNT_ID: "acc1", SNAP_MEDIA_DIR: "", SNAP_LOG_FILE: `/tmp/no-crash-sweep-${process.pid}.jsonl`, SNAP_BRAND_PROFILE_ID: "" };
  const server = new McpServer({ name: "t", version: "1" });
  registerTools(server, new SnapClient({ env, fetchImpl: fakeFetch(withRows) }), hosted ? { ...env, SNAP_TOOLSETS: "all", SNAP_COMPACT: "1" } : env, { hosted });
  const client = new Client({ name: "c", version: "1" });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(a), client.connect(b)]);
  const { tools } = await client.listTools();
  const bad = [];
  let normal = 0;
  for (const t of tools) {
    const props = t.inputSchema.properties ?? {};
    const args = (hosted && t.name === "snap_upload_customer_list" ? { values: ["a@b.com", "c@d.com"], kind: "email", name: "Customer list test" } : null) ?? ARGS[t.name] ?? Object.fromEntries((t.inputSchema.required ?? []).map((k) => [k, dummy(props[k], k)]));
    let text;
    let isError = false;
    try {
      const r = await Promise.race([client.callTool({ name: t.name, arguments: args }), new Promise((_, rej) => setTimeout(() => rej(new Error("timed out")), 10_000))]);
      text = (r.content ?? []).map((c) => c.text ?? "").join(" ");
      isError = Boolean(r.isError);
    } catch (e) {
      text = `THROWN ${e.message}`;
    }
    if (!isError) normal++;
    if (BAD.test(text) || /^THROWN/.test(text)) bad.push(`${t.name}: ${text.slice(0, 160)}`);
  }
  await client.close();
  return { count: tools.length, normal, bad };
}

for (const [label, rows, hosted] of [["empty lists", false, false], ["lists with rows", true, false], ["hosted, empty lists", false, true], ["hosted, lists with rows", true, true]]) {
  test(`no tool crashes inside our own code (${label})`, async () => {
    const r = await sweep(rows, hosted);
    assert.deepEqual(r.bad, [], `${r.bad.length} tool(s) crashed:\n${r.bad.join("\n")}`);
    assert.ok(r.normal >= (rows ? 60 : 40), `only ${r.normal} of ${r.count} tools gave a normal answer, so the sweep is not looking at enough`);
  });
}

test("every list type the code asks the client for is registered in ENTITIES", () => {
  const known = new Set(Object.keys(ENTITIES));
  const used = new Map();
  for (const f of readdirSync(new URL("../src/", import.meta.url)).filter((x) => x.endsWith(".js"))) {
    const src = readFileSync(new URL(`../src/${f}`, import.meta.url), "utf8");
    for (const m of src.matchAll(/listPaged\(\s*[`"'][^`"']*[`"']\s*,\s*"([a-z_]+)"/g)) used.set(m[1], f);
    for (const m of src.matchAll(/listPaged\(\s*`[^`]*`\s*,\s*"([a-z_]+)"/g)) used.set(m[1], f);
    for (const m of src.matchAll(/listChildren\(\s*"([a-z_]+)"\s*,[^,]+,\s*"([a-z_]+)"/g)) { used.set(m[1], f); used.set(m[2], f); }
  }
  const missing = [...used].filter(([name]) => !known.has(name)).map(([name, f]) => `${name} (used in ${f})`);
  assert.deepEqual(missing, []);
  assert.ok(used.size >= 8, "the scan found the list calls");
});
