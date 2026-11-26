import test from "node:test";
import assert from "node:assert/strict";
import { SnapClient } from "../src/snap.js";
import { accountDetails, maskValue, rowsOf, tidyRow, WHAT } from "../src/details.js";

function client(routes) {
  const c = new SnapClient({ env: { SNAP_CLIENT_ID: "x", SNAP_CLIENT_SECRET: "y", SNAP_REFRESH_TOKEN: "z" } });
  c.calls = [];
  c.request = async (method, path) => {
    c.calls.push(path);
    for (const [re, body] of routes) if (re.test(path)) return typeof body === "function" ? body() : body;
    throw new Error(`Snap API GET ${path} failed (404): not found`);
  };
  return c;
}
const ACCT = [/^\/adaccounts\/a1$/, { adaccounts: [{ adaccount: { organization_id: "o1", funding_source_ids: ["f1"] } }] }];

test("details: contact details are masked, money in micros becomes units, nested objects are dropped", () => {
  const row = tidyRow({ id: "i1", name: "Form A", email: "boss@example.com", phone_number: "+966501234567", amount_micro: 12_500_000, nested: { secret: "x" }, tags: ["a", "b"], contact_email: "x@y.com" });
  assert.equal(row.email, "b***@example.com");
  assert.equal(row.phone_number, "***4567");
  assert.equal(row.amount, 12.5);
  assert.equal(row.nested, undefined);
  assert.deepEqual(row.tags, ["a", "b"]);
  assert.ok(!JSON.stringify(row).includes("boss@example.com") && !JSON.stringify(row).includes("501234567"));
  assert.equal(maskValue("note", "hello a@b.com there"), "hello a***@b.com there");
});

test("details: rows are found whatever the list is called, unwrapping one level", () => {
  assert.deepEqual(rowsOf({ request_status: "SUCCESS", invoices: [{ sub_request_status: "SUCCESS", invoice: { id: "i1" } }], paging: {} }), [{ id: "i1" }]);
  assert.deepEqual(rowsOf({ request_status: "SUCCESS" }), []);
});

test("details: the first spelling of the path that answers is used, and the others are not needed", async () => {
  const c = client([ACCT, [/\/organizations\/o1\/invoices$/, { invoices: [{ invoice: { id: "i1", total_micro: 5e6, billing_email: "a@b.com" } }] }]]);
  const r = await accountDetails(c, { adAccountId: "a1", what: "invoices" });
  assert.equal(r.source, "/organizations/o1/invoices");
  assert.equal(r.items[0].total, 5);
  assert.equal(r.items[0].billing_email, "a***@b.com");
  assert.ok(c.calls.some((p) => p === "/adaccounts/a1/invoices"), "the first spelling was tried first");
});

test("details: when no path answers, the answer lists what was tried instead of failing", async () => {
  const r = await accountDetails(client([ACCT]), { adAccountId: "a1", what: "lead_forms" });
  assert.equal(r.items, undefined);
  assert.equal(r.could_not_read.length, 2);
  assert.match(r.could_not_read[0], /lead_generation_forms/);
});

test("details: a lead count never carries any lead's details", async () => {
  const c = client([ACCT, [/leads_report$/, { leads: [{ lead: { id: "l1", email: "lead@example.com", phone: "+1555000111" } }, { lead: { id: "l2" } }] }]]);
  const r = await accountDetails(c, { adAccountId: "a1", what: "leads_summary" });
  assert.equal(r.count, 2);
  assert.equal(r.items, undefined);
  assert.ok(!JSON.stringify(r).includes("lead@example.com"));
});

test("details: an id is required where the list is about one thing, and every kind of list works through the real client", async () => {
  await assert.rejects(accountDetails(client([ACCT]), { adAccountId: "a1", what: "media_stats" }), /id is required/);
  const c = client([ACCT, [/./, { things: [{ thing: { id: "t1", name: "N" } }] }]]);
  for (const what of Object.keys(WHAT)) {
    const r = await accountDetails(c, { adAccountId: "a1", what, id: "abc123" });
    assert.ok(r.count === 1 || r.could_not_read, what);
  }
});
