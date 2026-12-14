// The tool list goes to the AI at the start of every conversation. These parts are dropped from it because they cost tokens and
// tell the AI nothing it needs; tool calls are still checked in full.
import test from "node:test";
import assert from "node:assert/strict";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { registerTools } from "../src/tools.js";
import { SnapClient } from "../src/snap.js";

async function connect(env = {}) {
  const base = { SNAP_CLIENT_ID: "x", SNAP_CLIENT_SECRET: "y", SNAP_REFRESH_TOKEN: "z", SNAP_AD_ACCOUNT_ID: "acc1", SNAP_LOG_FILE: `/tmp/slim-${process.pid}.jsonl`, ...env };
  const server = new McpServer({ name: "t", version: "1" });
  registerTools(server, new SnapClient({ env: base, fetchImpl: async () => new Response("{}", { status: 500 }) }), base);
  const client = new Client({ name: "c", version: "1" });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(a), client.connect(b)]);
  return client;
}

for (const env of [{}, { SNAP_COMPACT: "1" }]) {
  test(`the tool list has no $schema, id pattern or default execution entry (${env.SNAP_COMPACT ? "compact" : "full"})`, async () => {
    const client = await connect(env);
    const { tools } = await client.listTools();
    const text = JSON.stringify(tools);
    assert.ok(tools.length > 50);
    assert.ok(!text.includes('"$schema"'));
    assert.ok(!text.includes("^[A-Za-z0-9_-]{1,64}$"));
    assert.ok(!text.includes('"taskSupport":"forbidden"'));
    const status = tools.find((t) => t.name === "snap_set_status");
    assert.equal(status.inputSchema.properties.id.type, "string");
    assert.ok(status._meta?.ui?.resourceUri, "the preview card link is kept");
  });
}

test("an id with the wrong characters is still refused when the tool is called", async () => {
  const client = await connect();
  const r = await client.callTool({ name: "snap_get_entity", arguments: { entity: "campaign", id: "bad id/../x" } });
  assert.equal(r.isError, true);
  assert.match(JSON.stringify(r.content), /pattern|Invalid|invalid/);
});

test("compact descriptions are whole sentences: never cut at e.g. and never cut short with …", async () => {
  const client = await connect({ SNAP_COMPACT: "1", SNAP_TOOLSETS: "all" });
  const { tools } = await client.listTools();
  const cut = [];
  for (const t of tools) {
    const texts = [[t.name, t.description], ...Object.entries(t.inputSchema.properties ?? {}).map(([k, p]) => [`${t.name}.${k}`, p.description])];
    for (const [where, d] of texts) if (d && (d.includes("…") || /\b(e\.g|i\.e)\.$/.test(d))) cut.push(`${where}: ${d}`);
  }
  assert.deepEqual(cut, []);
});
