import { test } from "node:test";
import assert from "node:assert/strict";
import { INSTRUCTIONS } from "../src/instructions.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";

test("instructions are short and point to the right tools", () => {
  assert.ok(INSTRUCTIONS.length < 2100);
  for (const t of ["snap_start_here", "snap_find", "snap_delivery_check", "PAUSED"]) assert.match(INSTRUCTIONS, new RegExp(t));
  for (const w of ["objective", "budget", "targeting", "goal"]) assert.match(INSTRUCTIONS, new RegExp("Before creating[^\\n]*" + w));
  assert.match(INSTRUCTIONS, /do not ask again/);
});

test("a client receives the instructions when it connects", async () => {
  const server = new McpServer({ name: "t", version: "1" }, { instructions: INSTRUCTIONS });
  const client = new Client({ name: "c", version: "1" });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(a), client.connect(b)]);
  assert.equal(client.getInstructions(), INSTRUCTIONS);
  await client.close();
});
