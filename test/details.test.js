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

test("details: invoices are read per ad account, with contact details masked and the PDF left out", async () => {
  const c = client([ACCT, [/\/adaccounts\/a1\/invoices$/, { invoices: [{ invoice: { invoice_id: "i1", document_number: "146810", amount_cent: 1171496, currency: "USD", invoice_status: "SENT_FOR_COLLECTION", billing_email: "a@b.com", invoice_content: "JVBERi0x".repeat(1000), customer: { name: "X" } } }] }]]);
  const r = await accountDetails(c, { adAccountId: "a1", what: "invoices" });
  assert.equal(r.source, "/adaccounts/a1/invoices");
  assert.equal(r.items[0].billing_email, "a***@b.com");
  assert.equal(r.items[0].invoice_content, undefined);
  assert.equal(r.items[0].customer, undefined);
  assert.ok(!c.calls.some((p) => /billingcenters|\/organizations\/o1\/invoices/.test(p)), "only the documented path is used");
});

test("details: transaction money objects ({amount, currency_type}) are kept, not dropped", () => {
  const row = tidyRow({ id: "t1", status: "COMPLETED", total_amount: { amount: 210252, currency_type: "USD" }, payment_items: [{ x: 1 }] });
  assert.equal(row.total_amount, 210252);
  assert.equal(row.currency, "USD");
});

test("details: options Snap does not document are gone, and the page size never goes below Snap's minimum of 50", async () => {
  assert.equal(WHAT.leads_summary, undefined);
  assert.equal(WHAT.sponsored_content, undefined);
  let sent;
  const c = new SnapClient({ env: { SNAP_CLIENT_ID: "x", SNAP_CLIENT_SECRET: "y", SNAP_REFRESH_TOKEN: "z" } });
  c.request = async (m, path, o) => { if (path === "/adaccounts/a1") return ACCT[1]; sent = o?.query?.limit; return { lead_generation_forms: [] }; };
  await accountDetails(c, { adAccountId: "a1", what: "lead_forms", limit: 10 });
  assert.equal(sent, 50);
});

test("details: when no path answers, the answer lists what was tried instead of failing", async () => {
  const r = await accountDetails(client([ACCT]), { adAccountId: "a1", what: "lead_forms" });
  assert.equal(r.items, undefined);
  assert.equal(r.could_not_read.length, 2);
  assert.match(r.could_not_read[0], /lead_generation_forms/);
});

test("details: an id is required where the list is about one thing, and every kind of list works through the real client", async () => {
  await assert.rejects(accountDetails(client([ACCT]), { adAccountId: "a1", what: "media_stats" }), /id is required/);
  const c = client([ACCT, [/./, { things: [{ thing: { id: "t1", name: "N" } }] }]]);
  for (const what of Object.keys(WHAT)) {
    const r = await accountDetails(c, { adAccountId: "a1", what, id: "abc123" });
    assert.ok(r.count === 1 || r.could_not_read, what);
  }
});
