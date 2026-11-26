import test from "node:test";
import assert from "node:assert/strict";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { registerTools } from "../src/tools.js";
import { OutsideApprovals } from "../remote/outside-approval.js";
import { readUserCookie, signUserCookie } from "../remote/crypto.js";
import { outsideApprovalOn } from "../remote/access.js";

// Workers have a global crypto; Node 18 does not.
globalThis.crypto ??= (await import("node:crypto")).webcrypto;

let DatabaseSync = null;
try { ({ DatabaseSync } = await import("node:sqlite")); } catch { /* older Node: the store tests are skipped */ }
const SKIP = !DatabaseSync;

// The Durable Object's sql.exec(query, ...params).toArray(), on top of an in-memory SQLite.
const fakeSql = () => {
  const db = new DatabaseSync(":memory:");
  return { exec: (q, ...p) => { const st = db.prepare(q); return /^\s*select/i.test(q) ? { toArray: () => st.all(...p) } : (st.run(...p), { toArray: () => [] }); } };
};

test("outside approval: waits, then approved only after the person decides; rejected stays rejected", { skip: SKIP }, () => {
  let t = 1_000_000;
  const s = new OutsideApprovals(fakeSql(), { now: () => t, publicUrl: "https://x.example/" });
  const a = s.status({ token: "apr_1", tool: "snap_set_status", summary: { tool: "snap_set_status" } });
  assert.equal(a.state, "pending");
  assert.match(a.url, /^https:\/\/x\.example\/approve\/[A-Za-z0-9_-]{30,}$/);
  assert.equal(s.status({ token: "apr_1", tool: "snap_set_status", summary: {} }).url, a.url, "asking again gives the same link");
  const id = a.url.split("/").pop();
  assert.equal(s.get(id).status, "pending");
  assert.deepEqual(s.decide(id, true), { ok: true, status: "approved" });
  assert.equal(s.status({ token: "apr_1", tool: "snap_set_status", summary: {} }).state, "approved");
  assert.equal(s.decide(id, false).ok, false, "a decision cannot be changed");
  const b = s.status({ token: "apr_2", tool: "snap_set_status", summary: {} });
  s.decide(b.url.split("/").pop(), false);
  assert.equal(s.status({ token: "apr_2", tool: "snap_set_status", summary: {} }).state, "rejected");
});

test("outside approval: a link that was never opened expires, and unknown ids are not found", { skip: SKIP }, () => {
  let t = 1_000_000;
  const s = new OutsideApprovals(fakeSql(), { now: () => t, ttlMs: 60_000, publicUrl: "https://x.example" });
  const a = s.status({ token: "apr_1", tool: "snap_set_status", summary: {} });
  const id = a.url.split("/").pop();
  t += 61_000;
  assert.equal(s.get(id).status, "expired");
  assert.deepEqual(s.decide(id, true), { ok: false, reason: "expired" });
  assert.equal(s.get("nope-nope-nope-nope"), null);
  assert.equal(s.decide("nope-nope-nope-nope", true).ok, false);
});

test("sign-in cookie: made by us it is read back; changed, foreign or empty it is not", async () => {
  const env = { TOKEN_KEY: "k".repeat(40) };
  const v = await signUserCookie(env, "user_abc-123");
  assert.equal(await readUserCookie(env, v), "user_abc-123");
  assert.equal(await readUserCookie(env, v.replace("user_abc", "user_xyz")), null);
  assert.equal(await readUserCookie({ TOKEN_KEY: "z".repeat(40) }, v), null);
  assert.equal(await readUserCookie(env, ""), null);
  assert.equal(await readUserCookie(env, "garbage"), null);
});

test("outside approval is on unless HOSTED_INCHAT_APPROVAL=1", () => {
  assert.equal(outsideApprovalOn({}), true);
  assert.equal(outsideApprovalOn({ HOSTED_INCHAT_APPROVAL: "1" }), false);
});

// The tool side: a change waits for the page, the code is not used up while waiting, and nothing is sent until the person approved.
async function setupTool(external) {
  const sent = [];
  const fake = {
    request: async (m, path) => {
      if (m === "POST") { sent.push(path); return { request_status: "SUCCESS", campaigns: [{ sub_request_status: "SUCCESS", campaign: { id: "c9", name: "N" } }] }; }
      return { request_status: "SUCCESS", campaigns: [] };
    },
    createEntity: async (entity, obj) => { sent.push(entity); return { id: "c9", name: obj.name }; },
  };
  const server = new McpServer({ name: "t", version: "1" });
  registerTools(server, fake, { SNAP_AD_ACCOUNT_ID: "acc1", SNAP_LOG_FILE: join(mkdtempSync(join(tmpdir(), "oa-")), "log.jsonl") }, { externalApproval: external });
  const client = new Client({ name: "c", version: "1" });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(a), client.connect(b)]);
  return { sent, call: (args) => client.callTool({ name: "snap_create_campaign", arguments: args }), close: () => client.close() };
}

test("tool: with outside approval the change waits for the page, keeps its code, and runs once after the click", async () => {
  let state = "pending";
  const asked = [];
  const external = { status: (x) => { asked.push(x); return state === "approved" ? { state } : state === "rejected" ? { state } : { state: "pending", url: "https://x.example/approve/abc", expires_in_seconds: 590 }; } };
  const t = await setupTool(external);
  const args = { name: "ZZ TEST", objective: "TRAFFIC" };
  const prev = JSON.parse((await t.call(args)).content[0].text);
  const confirm = { ...args, confirm: true, approval_token: prev.approval_token };
  const wait = JSON.parse((await t.call(confirm)).content[0].text);
  assert.equal(wait.waiting_for_the_persons_approval, true);
  assert.equal(wait.approval_link, "https://x.example/approve/abc");
  assert.deepEqual(t.sent, [], "nothing is sent while waiting");
  assert.equal(asked[0].token, prev.approval_token);
  state = "approved";
  const done = await t.call(confirm);
  assert.ok(!done.isError, JSON.stringify(done).slice(0, 300));
  assert.equal(t.sent.length, 1, "applied once after the click");
  const again = await t.call(confirm);
  assert.match(again.content[0].text, /already used/);
  assert.equal(t.sent.length, 1);
  await t.close();
});

test("tool: a rejected change is never sent, and a changed request still needs a new preview", async () => {
  let state = "rejected";
  const t = await setupTool({ status: () => ({ state }) });
  const prev = JSON.parse((await t.call({ name: "ZZ TEST A", objective: "TRAFFIC" })).content[0].text);
  const r = await t.call({ name: "ZZ TEST A", objective: "TRAFFIC", confirm: true, approval_token: prev.approval_token });
  assert.ok(r.isError);
  assert.match(r.content[0].text, /rejected/);
  state = "approved";
  const other = await t.call({ name: "ZZ DIFFERENT", objective: "TRAFFIC", confirm: true, approval_token: prev.approval_token });
  assert.ok(other.isError, "approved for one request does not cover another");
  assert.deepEqual(t.sent, []);
  await t.close();
});
