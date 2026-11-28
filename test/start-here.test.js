import test from "node:test";
import assert from "node:assert/strict";
import { startHere } from "../src/start.js";
import { setup } from "./helpers/harness.js";

const policy = (o = {}) => ({ readOnly: false, maxDailyBudget: 1000, maxBid: 50, maxAddedDailyBudget24h: 10000, ...o });
function fake({ me = { me: { email: "someone@example.com", display_name: "someone@example.com", snapchat_username: "u1", id: "x", member_status: "MEMBER" } }, account = { status: "ACTIVE", name: "Shop", currency: "USD", id: "a1" }, campaigns = [], squads = [], meFails = false, complete = true } = {}) {
  return {
    async request(m, p) {
      if (p === "/me") { if (meFails) throw new Error("401 unauthorized"); return me; }
      if (/^\/adaccounts\/[^/]+$/.test(p)) return { adaccounts: [{ adaccount: account }] };
      throw new Error(`unexpected ${p}`);
    },
    async listPaged(path, entity) { return { items: (entity === "campaign" ? campaigns : squads).map((x) => ({ [entity]: x })), complete, reason: "cut" }; },
  };
}
const accounts = async () => [{ id: "1", name: "Zyros", currency: "USD", organization: "Org" }, { id: "2", name: "Zyros Home", currency: "SAR", organization: "Org" }];

test("start here: not connected says so and what to do, and never throws", async () => {
  const r = await startHere(fake({ meFails: true }), { cfg: {}, policy: policy(), listAdAccounts: accounts });
  assert.equal(r.connected, false);
  assert.match(r.next_step, /connect/i);
});

test("start here: no ad account chosen lists the accounts to choose from by name, with a masked login and no personal details", async () => {
  const r = await startHere(fake(), { cfg: {}, policy: policy(), listAdAccounts: accounts });
  assert.equal(r.ad_account, null);
  assert.deepEqual(r.choose_from.map((a) => a.name), ["Zyros", "Zyros Home"]);
  assert.match(r.next_step, /ad_account_name/);
  const text = JSON.stringify(r);
  for (const secret of ["someone@example", "u1\"", "\"x\""]) assert.ok(!text.includes(secret), secret);
  assert.equal(r.signed_in.signed_in_as, "s***@example.com");
});

test("start here: with an account, shows the mode, a snapshot, and warns about active squads under paused campaigns", async () => {
  const r = await startHere(fake({
    campaigns: [{ id: "c1", status: "ACTIVE" }, { id: "c2", status: "PAUSED" }],
    squads: [{ id: "s1", status: "ACTIVE", campaign_id: "c1" }, { id: "s2", status: "ACTIVE", campaign_id: "c2" }, { id: "s3", status: "PAUSED", campaign_id: "c2" }],
  }), { cfg: { account: "a1" }, policy: policy(), listAdAccounts: accounts });
  assert.match(r.mode, /CHANGES ALLOWED/);
  assert.equal(r.ad_account.name, "Shop");
  assert.deepEqual(r.snapshot, { campaigns: { active: 1, paused: 1, total: 2 }, ad_squads: { active: 2, paused: 1, total: 3 } });
  assert.match(r.worth_a_look, /1 ad squad\(s\) are marked ACTIVE but sit under a paused campaign/);
  assert.ok(r.try_saying.length >= 6 && r.try_saying.every((x) => x.say && x.uses));
});

test("start here: read-only is stated plainly, an inactive account and a cut-off list are flagged", async () => {
  const r = await startHere(fake({ account: { status: "DISABLED", name: "Old", currency: "USD" }, complete: false }), { cfg: { account: "a1" }, policy: policy({ readOnly: true }), listAdAccounts: accounts });
  assert.match(r.mode, /READ-ONLY/);
  assert.match(r.warning, /DISABLED/);
  assert.match(r.note, /incomplete/);
});

test("snap_start_here through the server", async () => {
  const h = await setup();
  const r = await h.call("snap_start_here", {});
  assert.equal(r.data.connected, true);
  assert.ok(r.data.snapshot.campaigns.total >= 2);
  assert.ok(!JSON.stringify(r.data).includes("Tester"), "no raw name");
});

test("start here: a read-only connection says how to get changes (the hint becomes the card's warning), and the changes-allowed text matches the caps", async () => {
  const ro = await startHere(fake(), { cfg: { account: "a1" }, policy: { ...policy(), readOnly: true, readOnlyHint: "Remove the connector and sign in again with Allow changes ticked." }, listAdAccounts: accounts });
  assert.match(ro.mode, /^READ-ONLY/);
  assert.equal(ro.warning, "Remove the connector and sign in again with Allow changes ticked.");
  const rw = await startHere(fake(), { cfg: { account: "a1" }, policy: { ...policy(), readOnly: false, limitsOff: true }, listAdAccounts: accounts });
  assert.match(rw.mode, /^CHANGES ALLOWED.*no spending cap/);
  assert.doesNotMatch(rw.mode, /spending limits apply/);
  const rw2 = await startHere(fake(), { cfg: { account: "a1" }, policy: { ...policy(), readOnly: false }, listAdAccounts: accounts });
  assert.match(rw2.mode, /spending limits apply/);
});
