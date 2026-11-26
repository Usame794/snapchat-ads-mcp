import test from "node:test";
import assert from "node:assert/strict";
import { billingCheck, judgeInvoices } from "../src/hygiene.js";

const NOW = Date.parse("2026-11-26T10:00:00Z");

test("invoices: only invoices past their due date and not collected are warned about", () => {
  const j = judgeInvoices([
    { invoice_number: "1", status: "COLLECTED", due_date: "2026-08-01", total: 100 },
    { invoice_number: "1172918", status: "SENT_FOR_COLLECTION", due_date: "2026-11-01", total: 313165, currency: "USD" },
    { invoice_number: "1185566", status: "SENT_FOR_COLLECTION", due_date: "2026-12-02", total: 76867, currency: "USD" },
    { invoice_number: "3", status: "VOID", due_date: "2026-01-01", total: 5 },
    { invoice_number: "4" }, // no status: not judged
  ], NOW);
  assert.equal(j.unpaid.length, 2);
  assert.equal(j.unpaid_total, 390032);
  assert.equal(j.findings.length, 1);
  assert.match(j.findings[0].detail, /1172918 of 313165 USD was due on 2026-11-01 \(25 days ago\)/);
  assert.equal(j.findings[0].severity, "WARN");
});

test("billing check: an overdue invoice turns the verdict to ATTENTION; unreadable invoices change nothing", async () => {
  const mk = (invoices) => ({
    async request(m, path) {
      if (/^\/adaccounts\/a1$/.test(path)) return { adaccounts: [{ adaccount: { status: "ACTIVE", organization_id: "o1", funding_source_ids: ["f1"], currency: "USD" } }] };
      if (/\/invoices$/.test(path)) { if (!invoices) throw new Error("404"); return { invoices: invoices.map((invoice) => ({ invoice })) }; }
      throw new Error(`404 ${path}`);
    },
    async listPaged(path) {
      if (path.endsWith("/campaigns")) return { items: [], complete: true };
      if (path.endsWith("/fundingsources")) return { items: [{ id: "f1", type: "LINE_OF_CREDIT", status: "ACTIVE", available_credit_micro: 1e12, currency: "USD" }], complete: true };
      return { items: [], complete: true };
    },
    async listChildren() { return []; },
  });
  const late = await billingCheck(mk([{ id: "i1", status: "SENT_FOR_COLLECTION", due_date: "2026-11-01", total_micro: 5e6 }]), { adAccountId: "a1", now: NOW });
  assert.equal(late.verdict, "ATTENTION");
  assert.ok(late.findings.some((f) => f.code === "INVOICE_OVERDUE"));
  assert.equal(late.invoices.not_yet_collected, 1);
  assert.match(late.invoices.note, /per ad account/);
  assert.doesNotMatch(late.invoices.note, /billing center/);
  const none = await billingCheck(mk(null), { adAccountId: "a1", now: NOW });
  assert.equal(none.invoices, undefined);
  assert.equal(none.verdict, "OK");
});

test("invoices: Snap's documented shape (amount_cent, document_number, invoice_status) is read: cents become units, the number shows", () => {
  const j = judgeInvoices([
    { invoice_id: "u1", document_number: "146810", amount_cent: 1171496, currency: "USD", due_date: "2026-11-01T00:00:00.000Z", invoice_status: "SENT_FOR_COLLECTION" },
    { invoice_id: "u2", document_number: "151141", amount_cent: 375222, currency: "USD", due_date: "2026-08-01T00:00:00.000Z", invoice_status: "COLLECTED" },
  ], NOW);
  assert.equal(j.unpaid.length, 1);
  assert.equal(j.unpaid[0].number, "146810");
  assert.equal(j.unpaid[0].amount, 11714.96);
  assert.equal(j.unpaid_total, 11714.96);
  assert.match(j.findings[0].detail, /146810 of 11714\.96 USD/);
});
