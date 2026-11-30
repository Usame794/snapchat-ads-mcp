import { test } from "node:test";
import assert from "node:assert/strict";
import { toolTitle } from "../src/tool-titles.js";
import { registerTools } from "../src/tools.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";

test("titles are made from the tool name", () => {
  assert.equal(toolTitle("snap_list_campaigns"), "List campaigns");
  assert.equal(toolTitle("snap_create_adsquad"), "Create ad squad");
  assert.equal(toolTitle("snap_capi_status"), "Conversions API status");
  assert.equal(toolTitle("snap_blended_roas"), "Blended ROAS");
  assert.equal(toolTitle("snap_ping"), "Ping");
});

test("every tool has a title and a read-only or destructive hint (directories require both)", async () => {
  const server = new McpServer({ name: "t", version: "1" });
  registerTools(server, { request: async () => ({}) }, { SNAP_AD_ACCOUNT_ID: "x", SNAP_TOOLSETS: "all" });
  const client = new Client({ name: "c", version: "1" });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(a), client.connect(b)]);
  const { tools } = await client.listTools();
  assert.ok(tools.length >= 90);
  for (const t of tools) {
    const title = t.title ?? t.annotations?.title;
    assert.ok(title && title.length >= 3 && title.length <= 60, `${t.name} needs a title of 3 to 60 characters, got ${JSON.stringify(title)}`);
    assert.ok(!/_/.test(title), `${t.name}: the title must not contain underscores: ${title}`);
    assert.ok(t.annotations?.readOnlyHint !== undefined || t.annotations?.destructiveHint !== undefined, `${t.name} needs a readOnlyHint or destructiveHint`);
  }
  await client.close();
});

test("every file in src/tools/ is registered from src/tools.js, so a new area cannot be forgotten", async () => {
  const { readdirSync, readFileSync } = await import("node:fs");
  const main = readFileSync(new URL("../src/tools.js", import.meta.url), "utf8");
  const files = readdirSync(new URL("../src/tools/", import.meta.url)).filter((f) => f.endsWith(".js") && !["context.js", "shared.js"].includes(f));
  assert.ok(files.length >= 10);
  for (const f of files) assert.ok(main.includes(`./tools/${f}`), `${f} is not imported by src/tools.js`);
});
