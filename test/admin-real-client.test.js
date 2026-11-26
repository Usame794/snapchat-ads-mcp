import test from "node:test";
import assert from "node:assert/strict";
import { SnapClient } from "../src/snap.js";
import { accountAdmin } from "../src/admin.js";
import { listProfiles } from "../src/profiles.js";

// The real SnapClient pager, with only the network faked: a list of an entity the client did not know used to crash it.
function client(routes) {
  const c = new SnapClient({ env: { SNAP_CLIENT_ID: "x", SNAP_CLIENT_SECRET: "y", SNAP_REFRESH_TOKEN: "z" } });
  c.request = async (method, path) => {
    for (const [re, body] of routes) if (re.test(path)) return typeof body === "function" ? body() : body;
    throw new Error(`Snap API GET ${path} failed (404)`);
  };
  return c;
}

test("account admin and profiles work through the real pager (billing centers, members, roles, profiles)", async () => {
  const c = client([
    [/^\/adaccounts\/a1$/, { adaccounts: [{ adaccount: { name: "A", organization_id: "o1", status: "ACTIVE" } }] }],
    [/billingcenters$/, { billingcenters: [{ billingcenter: { id: "b1", name: "Main", currency: "USD" } }] }],
    [/members$/, { members: [{ member: { id: "m1", email: "a@b.com", member_status: "ACTIVE" } }] }],
    [/roles$/, { roles: [{ role: { member_id: "m1", type: "ADMIN" } }] }],
    [/organizations\/o1\/public_profiles$/, { public_profiles: [{ sub_request_status: "SUCCESS", public_profile: { id: "p1", display_name: "TORA" } }] }],
  ]);
  const r = await accountAdmin(c, { adAccountId: "a1" });
  assert.equal(r.could_not_read, undefined, JSON.stringify(r.could_not_read));
  assert.equal(r.billing_centers.length, 1);
  assert.equal(r.access.people, 1);
  const p = await listProfiles(c, { adAccountId: "a1" });
  assert.deepEqual(p.profiles, [{ id: "p1", name: "TORA" }]);
});
