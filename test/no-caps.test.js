import test from "node:test";
import assert from "node:assert/strict";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadPolicy } from "../src/policy.js";
import { registerTools } from "../src/tools.js";

test("SNAP_LIMITS=off: no caps on amounts or increases; the lowest budget stays; the defaults are unchanged otherwise", () => {
  const off = loadPolicy({ SNAP_LIMITS: "off" });
  assert.equal(off.limitsOff, true);
  assert.ok(off.maxDailyBudget >= 1e9 && off.maxBid >= 1e9 && off.maxLifetimeBudget >= 1e9 && off.maxActivationDailyBudget >= 1e9 && off.maxAddedDailyBudget24h >= 1e9);
  assert.ok(off.maxIncreasePct >= 1e5 && off.maxBidIncreasePct >= 1e5);
  assert.equal(off.minDailyBudget, 5, "Snap's own minimum stays");
  const on = loadPolicy({});
  assert.equal(on.limitsOff, false);
  assert.deepEqual([on.maxDailyBudget, on.maxBid, on.maxIncreasePct, on.maxBidIncreasePct], [1000, 50, 100, 50]);
  assert.equal(loadPolicy({ SNAP_LIMITS: "off", SNAP_MAX_DAILY_BUDGET: "10" }).maxDailyBudget >= 1e9, true, "off wins over a cap that was also set");
});

async function setup(env) {
  const squad = { id: "s1", name: "Squad", status: "PAUSED", daily_budget_micro: 20e6, campaign_id: "c1", ad_account_id: "acc1", updated_at: "2026-11-01T00:00:00Z" };
  const fake = {
    request: async (m, path) => {
      if (/^\/adsquads\/s1$/.test(path)) return { request_status: "SUCCESS", adsquads: [{ sub_request_status: "SUCCESS", adsquad: squad }] };
      if (/^\/adaccounts\/acc1$/.test(path)) return { request_status: "SUCCESS", adaccounts: [{ sub_request_status: "SUCCESS", adaccount: { id: "acc1", currency: "USD", status: "ACTIVE" } }] };
      return { request_status: "SUCCESS" };
    },
    getEntity: async () => squad,
    listChildren: async () => [],
    listPaged: async () => ({ items: [], complete: true }),
  };
  const server = new McpServer({ name: "t", version: "1" });
  registerTools(server, fake, { SNAP_AD_ACCOUNT_ID: "acc1", SNAP_LOG_FILE: join(mkdtempSync(join(tmpdir(), "nc-")), "log.jsonl"), ...env });
  const client = new Client({ name: "c", version: "1" });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(a), client.connect(b)]);
  return { call: (args) => client.callTool({ name: "snap_set_daily_budget", arguments: args }) };
}

test("a budget far above the old caps previews fine with limits off, and is refused with the defaults", async () => {
  const args = { entity: "adsquad", id: "s1", daily_budget: 50_000 };
  const off = await (await setup({ SNAP_LIMITS: "off" })).call(args);
  assert.ok(!off.isError, JSON.stringify(off).slice(0, 300));
  assert.ok(JSON.parse(off.content[0].text).approval_token, "still previewed first, with an approval token");
  const on = await (await setup({})).call(args);
  assert.ok(on.isError);
  assert.match(on.content[0].text, /absolute limit|SNAP_MAX_DAILY_BUDGET/);
});

test("read-only: a refused change and a preview both say what the person can do, using the hint when there is one", async () => {
  const hint = "Remove the connector and sign in again with Allow changes ticked.";
  const t = await setup({ SNAP_READ_ONLY: "1", SNAP_READ_ONLY_HINT: hint });
  const args = { entity: "adsquad", id: "s1", daily_budget: 30 };
  const preview = await t.call(args);
  assert.match(preview.content[0].text, /This connection is in read-only mode: this preview cannot be applied\. Remove the connector/);
  const confirm = await t.call({ ...args, confirm: true, approval_token: "apr_x" });
  assert.ok(confirm.isError);
  assert.match(confirm.content[0].text, /read-only mode, so nothing was sent\. Remove the connector/);
  const plain = await (await setup({ SNAP_READ_ONLY: "1" })).call(args);
  assert.match(plain.content[0].text, /Set SNAP_READ_ONLY=0 to allow changes/);
});
