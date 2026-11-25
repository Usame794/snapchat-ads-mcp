import test from "node:test";
import assert from "node:assert/strict";
import { accountAdmin } from "../src/admin.js";

function fake({ failRoles = false, failBilling = false } = {}) {
  return {
    async request(method, path) {
      if (method !== "GET") throw new Error("writes are not allowed");
      if (/^\/adaccounts\/a1$/.test(path)) return { adaccounts: [{ adaccount: { name: "Acct", status: "ACTIVE", currency: "USD", timezone: "Asia/Riyadh", billing_type: "IO", organization_id: "o1", funding_source_ids: ["f1"], lifetime_spend_cap_micro: 5e9 } }] };
      throw new Error(`unexpected ${path}`);
    },
    async listPaged(path, entity) {
      if (path.endsWith("/billingcenters")) { if (failBilling) throw new Error("403 forbidden"); return { items: [{ billingcenter: { id: "b1", name: "Main", currency: "USD", country: "SA", email_address: "boss@example.com", address_line_1: "1 Secret St" } }], complete: true }; }
      if (path.endsWith("/members")) return { items: [{ member: { id: "m1", email: "osama@example.com", display_name: "Osama G", member_status: "ACTIVE" } }, { member: { id: "m2", email: "friend@example.com", member_status: "ACTIVE" } }], complete: true };
      if (path.endsWith("/roles")) { if (failRoles) throw new Error("403 no roles"); return { items: [{ role: { member_id: "m1", type: "ADMIN" } }, { role: { member_id: "m2", type: "MEMBER" } }, { role: { member_id: "mX", type: "MEMBER" } }], complete: true }; }
      throw new Error(`unexpected ${path} ${entity}`);
    },
  };
}

test("accountAdmin: settings, billing centers and roles, with nobody's email, name or address in the answer", async () => {
  const r = await accountAdmin(fake(), { adAccountId: "a1" });
  assert.equal(r.ad_account.timezone, "Asia/Riyadh");
  assert.equal(r.ad_account.lifetime_spend_cap, 5000);
  assert.deepEqual(r.billing_centers, [{ id: "b1", name: "Main", currency: "USD", country: "SA" }]);
  assert.equal(r.access.people, 3);
  assert.deepEqual(r.access.by_role, { ADMIN: 1, MEMBER: 2 });
  const text = JSON.stringify(r);
  for (const secret of ["osama@example.com", "friend@example.com", "boss@example.com", "Secret St", "Osama G"]) assert.ok(!text.includes(secret), `${secret} must not appear`);
  assert.ok(r.access.list.some((p) => p.person === "o***@example.com" && p.role === "ADMIN"));
  assert.ok(r.access.list.some((p) => /not visible/.test(p.person)), "a role holder this login cannot see is not guessed");
});

test("accountAdmin: a part this login may not read says so and the rest still works", async () => {
  const r = await accountAdmin(fake({ failRoles: true, failBilling: true }), { adAccountId: "a1" });
  assert.match(r.could_not_read.billing_centers, /403/);
  assert.equal(r.access.people, 2);
  assert.match(r.access.note, /Roles could not be read/);
});

test("accountAdmin: only ever reads", async () => {
  const calls = [];
  const c = fake();
  const orig = c.request.bind(c);
  c.request = async (m, p) => { calls.push(m); return orig(m, p); };
  await accountAdmin(c, { adAccountId: "a1" });
  assert.ok(calls.every((m) => m === "GET"));
});
