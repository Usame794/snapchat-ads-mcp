import test from "node:test";
import assert from "node:assert/strict";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { existsSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { registerTools } from "../src/tools.js";
import { downloadCsvText } from "../src/media-url.js";
import { identifiersFromCsvText, identifiersFromValues } from "../src/customer-list.js";
import { downloadAsyncReport } from "../src/async-report.js";
import { readLogStrict } from "../src/audit-log.js";

async function setup({ hosted = true } = {}) {
  const calls = [];
  const logFile = join(mkdtempSync(join(tmpdir(), "ht-")), "log.jsonl");
  const fake = {
    request: async (m, path, o) => { calls.push({ m, path, body: o?.body }); if (m === "GET" && path === "/adaccounts/acc1/segments") return { segments: [{ segment: { id: "seg1", name: "Existing", source_type: "FIRST_PARTY" } }] }; return { request_status: "SUCCESS" }; },
    getEntity: async (e, id) => ({ id, name: "Existing", description: "old", retention_in_days: 30, ad_account_id: "acc1", source_type: "FIRST_PARTY" }),
    updateEntity: async (e, obj) => { calls.push({ update: e, obj }); return obj; },
    createEntity: async (entity, obj) => { calls.push({ create: entity, obj }); return { id: "seg1", name: obj.name }; },
  };
  const server = new McpServer({ name: "t", version: "1" });
  registerTools(server, fake, { SNAP_AD_ACCOUNT_ID: "acc1", SNAP_TOOLSETS: "all", SNAP_COMPACT: "1", SNAP_LOG_FILE: logFile }, { hosted });
  const client = new Client({ name: "c", version: "1" });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(a), client.connect(b)]);
  return { calls, logFile, client, call: (name, args) => client.callTool({ name, arguments: args }) };
}

test("hosted: every creation tool is offered, including pixel audiences and lookalikes", async () => {
  const t = await setup();
  const names = (await t.client.listTools()).tools.map((x) => x.name);
  for (const n of ["snap_create_pixel_audience", "snap_create_lookalike", "snap_upload_customer_list", "snap_upload_media_from_url", "snap_create_campaign"]) assert.ok(names.includes(n), n);
  assert.ok(names.length >= 85, `${names.length} tools`);
});

test("hosted customer list: values are hashed in memory, only counts are shown, nothing raw reaches the log, and the upload sends hashes", async () => {
  const t = await setup();
  const args = { values: ["Ann@Example.com", "ann@example.com", "bob@example.com", "not an email"], kind: "email", name: "Customers test" };
  const prev = await t.call("snap_upload_customer_list", args);
  const body = JSON.parse(prev.content[0].text);
  assert.equal(body.would_upload.valid_unique, 2);
  assert.equal(body.would_upload.invalid_skipped, 1);
  assert.equal(body.would_upload.duplicates_removed, 1);
  assert.ok(!JSON.stringify(prev).includes("example.com"), "no raw value in the preview");
  const done = await t.call("snap_upload_customer_list", { ...args, confirm: true, approval_token: body.approval_token });
  assert.ok(!done.isError, JSON.stringify(done).slice(0, 300));
  const post = t.calls.find((c) => c.m === "POST" && /\/segments\/seg1\/users$/.test(c.path));
  assert.ok(post, "hashes were uploaded");
  const sent = JSON.stringify(post.body);
  assert.match(sent, /EMAIL_SHA256/);
  assert.ok(!/example\.com/i.test(sent), "only hashes were sent");
  const log = JSON.stringify(readLogStrict(t.logFile));
  assert.ok(!/example\.com|ann@|bob@/i.test(log), "no raw value in the log");
});

test("hosted customer list: a changed list needs a new preview, and values and a link together are refused", async () => {
  const t = await setup();
  const prev = JSON.parse((await t.call("snap_upload_customer_list", { values: ["a@b.com"], kind: "email", name: "List one" })).content[0].text);
  const other = await t.call("snap_upload_customer_list", { values: ["a@b.com", "c@d.com"], kind: "email", name: "List one", confirm: true, approval_token: prev.approval_token });
  assert.ok(other.isError);
  const both = await t.call("snap_upload_customer_list", { values: ["a@b.com"], csv_url: "https://cdn.example.com/a.csv", kind: "email", name: "List two" });
  assert.ok(both.isError);
  assert.match(both.content[0].text, /either values/);
});

test("customer list parsing: a CSV in memory, phone numbers and a plain list", () => {
  const csv = "Name,E-Mail\nA,a@b.com\nB,B@b.com\nC,bad\nD,a@b.com\n";
  const r = identifiersFromCsvText(csv, { kind: "email" });
  assert.deepEqual([r.rows, r.valid, r.invalid, r.duplicates, r.column], [4, 2, 1, 1, "e-mail"]);
  const p = identifiersFromValues(["+966501234567", "0501234567", "123"], { kind: "phone", defaultCountryCode: "966" });
  assert.equal(p.valid, 1, "both spellings of one number count once");
  assert.equal(p.invalid, 1);
  assert.throws(() => identifiersFromValues([], { kind: "email" }), /at least one/);
});

test("csv link: same address rules as pictures, redirects checked, size and type limits", async () => {
  const csv = (body, type = "text/csv", status = 200, extra = {}) => new Response(body, { status, headers: { "content-type": type, ...extra } });
  const ok = (u) => downloadCsvText(u, { fetchImpl: async () => csv("Email\na@b.com\n"), lookup: async () => ["8.8.8.8"] });
  assert.match(await ok("https://cdn.example.com/a.csv"), /a@b.com/);
  await assert.rejects(downloadCsvText("http://cdn.example.com/a.csv", { fetchImpl: async () => csv("x") }), /https/);
  await assert.rejects(downloadCsvText("https://127.0.0.1/a.csv", { fetchImpl: async () => csv("x") }), /IP address/);
  await assert.rejects(downloadCsvText("https://cdn.example.com/a.csv", { fetchImpl: async () => csv("x"), lookup: async () => ["10.0.0.1"] }), /private address/);
  await assert.rejects(downloadCsvText("https://cdn.example.com/a.csv", { fetchImpl: async () => csv("x", "image/png"), lookup: async () => ["8.8.8.8"] }), /not a CSV/);
  await assert.rejects(downloadCsvText("https://cdn.example.com/a.csv", { fetchImpl: async () => csv("x", "text/csv", 200, { "content-length": String(30 * 1024 * 1024) }), lookup: async () => ["8.8.8.8"] }), /20 MB/);
  let n = 0;
  await assert.rejects(downloadCsvText("https://cdn.example.com/a.csv", { fetchImpl: async () => (n++ === 0 ? new Response(null, { status: 302, headers: { location: "https://evil.example.com/b.csv" } }) : csv("x")), lookup: async (h) => (h === "evil.example.com" ? ["127.0.0.1"] : ["8.8.8.8"]) }), /private address/);
});

test("hosted async report: the rows come back in the answer, cut to a size limit, and nothing is written to a folder", async () => {
  const text = ["a,b", ...Array.from({ length: 500 }, (_, i) => `${i},${"x".repeat(100)}`)].join("\n");
  const client = { request: async () => ({ async_stats_report_results: [{ async_stats_report_result: { async_status: "COMPLETED", result: "https://downloads.snapchat.com/r.csv" } }] }) };
  const fetchImpl = async () => new Response(text, { status: 200 });
  const dir = join(mkdtempSync(join(tmpdir(), "ar-")), "should-stay-empty");
  const r = await downloadAsyncReport(client, { entity: "campaign", id: "c1", report_run_id: "r1", fetchImpl, dir, inline: true, inlineMaxChars: 5000 });
  assert.equal(r.downloaded, true);
  assert.equal(r.rows, 500);
  assert.equal(r.header, "a,b");
  assert.ok(r.shown > 10 && r.shown < 500, `${r.shown} rows shown`);
  assert.match(r.note, /first \d+ of 500 rows/);
  assert.ok(JSON.stringify(r).length < 6000);
  assert.equal(r.path, undefined);
  assert.equal(existsSync(dir), false, "no folder was created");
  const small = await downloadAsyncReport(client, { entity: "campaign", id: "c1", report_run_id: "r1", fetchImpl: async () => new Response("a,b\n1,2\n"), dir, inline: true });
  assert.deepEqual(small.csv_rows, ["1,2"]);
  assert.equal(small.note, undefined);
});

test("update audience users: add and remove send hashes to the existing audience, previews show only counts, nothing raw is sent or logged", async () => {
  for (const [action, method] of [["add", "POST"], ["remove", "DELETE"]]) {
    const t = await setup();
    const args = { segment_id: "seg1", action, values: ["Ann@Example.com", "ann@example.com", "bob@example.com", "nope"], kind: "email" };
    const prev = await t.call("snap_update_audience_users", args);
    const body = JSON.parse(prev.content[0].text);
    assert.equal(body.applied, false);
    assert.equal(body[`would_${action}`].valid_unique, 2);
    assert.equal(body[`would_${action}`].invalid_skipped, 1);
    assert.ok(!JSON.stringify(prev).includes("example.com"), "no raw value in the preview");
    assert.equal(t.calls.filter((c) => c.m && c.m !== "GET").length, 0, "the preview sent nothing");
    const done = await t.call("snap_update_audience_users", { ...args, confirm: true, approval_token: body.approval_token });
    assert.ok(!done.isError, JSON.stringify(done).slice(0, 300));
    const sentCalls = t.calls.filter((c) => c.m === method && /\/segments\/seg1\/users$/.test(c.path));
    assert.equal(sentCalls.length, 1, `${method} sent once`);
    assert.match(JSON.stringify(sentCalls[0].body), /EMAIL_SHA256/);
    assert.equal(sentCalls[0].body.users[0].data.length, 2);
    assert.ok(!/example\.com/i.test(JSON.stringify(sentCalls[0].body)), "only hashes were sent");
    assert.ok(!t.calls.some((c) => c.create), "no new audience was created");
    const log = JSON.stringify(readLogStrict(t.logFile));
    assert.ok(!/example\.com|ann@|bob@/i.test(log), "no raw value in the log");
    assert.match(log, action === "add" ? /added 2 hashed email/ : /removed 2 hashed email/);
  }
});

test("update audience users: a changed list needs a new preview, one source is required, and it is never auto-applied", async () => {
  const t = await setup();
  const prev = JSON.parse((await t.call("snap_update_audience_users", { segment_id: "seg1", action: "add", values: ["a@b.com"], kind: "email" })).content[0].text);
  const other = await t.call("snap_update_audience_users", { segment_id: "seg1", action: "add", values: ["a@b.com", "c@d.com"], kind: "email", confirm: true, approval_token: prev.approval_token });
  assert.ok(other.isError);
  const both = await t.call("snap_update_audience_users", { segment_id: "seg1", action: "add", values: ["a@b.com"], csv_url: "https://cdn.example.com/a.csv", kind: "email" });
  assert.ok(both.isError);
  assert.match(both.content[0].text, /either values/);
  const none = await t.call("snap_update_audience_users", { segment_id: "seg1", action: "remove", kind: "email" });
  assert.ok(none.isError);
  const noValid = await t.call("snap_update_audience_users", { segment_id: "seg1", action: "remove", values: ["nope"], kind: "email" });
  assert.match(noValid.content[0].text, /No valid email/);
});

test("update audience users: an audience that is not in this ad account is refused and nothing is sent", async () => {
  const t = await setup();
  const r = await t.call("snap_update_audience_users", { segment_id: "999", action: "remove", values: ["a@b.com"], kind: "email" });
  assert.ok(r.isError);
  assert.match(r.content[0].text, /not one of this ad account's audiences/);
  assert.equal(t.calls.filter((c) => c.m && c.m !== "GET").length, 0);
});

test("update audience: only the given fields change, the preview shows before and after, and a no-op or empty edit is refused", async () => {
  const t = await setup();
  const args = { segment_id: "seg1", name: "Renamed audience", retention_days: 90 };
  const prev = JSON.parse((await t.call("snap_update_audience", args)).content[0].text);
  assert.deepEqual(prev.would_change, { name: { from: "Existing", to: "Renamed audience" }, retention_in_days: { from: 30, to: 90 } });
  assert.equal(t.calls.filter((c) => c.update).length, 0, "the preview changed nothing");
  const done = await t.call("snap_update_audience", { ...args, confirm: true, approval_token: prev.approval_token });
  assert.ok(!done.isError, JSON.stringify(done).slice(0, 300));
  const up = t.calls.find((c) => c.update === "segment");
  assert.deepEqual([up.obj.name, up.obj.retention_in_days, up.obj.description], ["Renamed audience", 90, "old"]);
  assert.match(JSON.stringify(readLogStrict(t.logFile)), /edited name, retention_in_days/);
  assert.ok((await t.call("snap_update_audience", { segment_id: "seg1" })).isError, "nothing given");
  assert.match((await t.call("snap_update_audience", { segment_id: "seg1", name: "Existing" })).content[0].text, /Nothing to change/);
  assert.match((await t.call("snap_update_audience", { segment_id: "999", name: "Whatever" })).content[0].text, /not one of this ad account's audiences/);
});
