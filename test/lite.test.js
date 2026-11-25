import test from "node:test";
import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { registerTools } from "../src/tools.js";
import { CORE_TOOLS, LITE_TOOLS } from "../src/toolsets.js";

const base = { SNAP_CLIENT_ID: "x", SNAP_CLIENT_SECRET: "y", SNAP_REFRESH_TOKEN: "z", SNAP_AD_ACCOUNT_ID: "a", SNAP_MEDIA_DIR: "" };
async function list(extra) {
  const server = new McpServer({ name: "t", version: "1" });
  registerTools(server, { request: async () => ({}) }, { ...base, ...extra });
  const client = new Client({ name: "c", version: "1" });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(a), client.connect(b)]);
  const { tools } = await client.listTools();
  await client.close();
  return tools;
}
const size = (tools) => JSON.stringify(tools).length;

test("lite: a small set of everyday tools, all of which exist, and about a third of the core set's size or less", async () => {
  const lite = await list({ SNAP_TOOLSETS: "lite" });
  const core = await list({ SNAP_TOOLSETS: "core" });
  assert.equal(lite.length, LITE_TOOLS.length);
  assert.ok(lite.length >= 20 && lite.length <= 28, `${lite.length} tools`);
  assert.deepEqual(lite.map((t) => t.name).sort(), [...LITE_TOOLS].sort());
  for (const name of LITE_TOOLS) assert.ok(CORE_TOOLS.includes(name), `${name} is also in the core set`);
  assert.ok(size(lite) < size(core) / 2.5, `lite ${size(lite)} chars vs core ${size(core)}`);
  assert.ok(size(lite) < 32_000, `lite is ${size(lite)} chars`);
});

test("lite: short descriptions that still say what the tool does and keep every parameter's name", async () => {
  const lite = await list({ SNAP_TOOLSETS: "lite" });
  const full = await list({ SNAP_TOOLSETS: "all" });
  for (const t of lite) {
    assert.ok(t.description.length <= 400, `${t.name}: ${t.description.length} chars`);
    const f = full.find((x) => x.name === t.name);
    assert.deepEqual(Object.keys(t.inputSchema.properties ?? {}), Object.keys(f.inputSchema.properties ?? {}), `${t.name} keeps its parameters`);
  }
});

test("compact mode (SNAP_COMPACT=1) shortens descriptions without hiding tools", async () => {
  const normal = await list({ SNAP_TOOLSETS: "core" });
  const compact = await list({ SNAP_TOOLSETS: "core", SNAP_COMPACT: "1" });
  assert.equal(compact.length, normal.length);
  assert.ok(size(compact) < size(normal));
});
