import test from "node:test";
import assert from "node:assert/strict";
import { listProfiles, resolveProfile } from "../src/profiles.js";

function fake({ profiles = [{ profile: { id: "p1", display_name: "TORA MATCHA" } }], fail = [] } = {}) {
  return {
    async request(m, path) { if (/^\/adaccounts\/a1$/.test(path)) return { adaccounts: [{ adaccount: { organization_id: "o1" } }] }; throw new Error(`unexpected ${path}`); },
    async listPaged(path) { if (fail.some((f) => path.includes(f))) throw new Error("404 not found"); return { items: profiles, complete: true }; },
  };
}

test("profiles: listed with ids and names", async () => {
  const r = await listProfiles(fake(), { adAccountId: "a1" });
  assert.deepEqual(r.profiles, [{ id: "p1", name: "TORA MATCHA" }]);
});

test("profiles: falls back to the ad account path when the organization path is refused", async () => {
  const r = await listProfiles(fake({ fail: ["/organizations/"] }), { adAccountId: "a1" });
  assert.equal(r.profiles.length, 1);
  assert.match(r.source, /adaccounts/);
});

test("resolveProfile: a given or configured id wins; the only profile is used; several are listed; none says what to do", async () => {
  assert.equal(await resolveProfile(fake(), { given: "mine", adAccountId: "a1" }), "mine");
  assert.equal(await resolveProfile(fake(), { configured: "cfg", adAccountId: "a1" }), "cfg");
  assert.equal(await resolveProfile(fake(), { adAccountId: "a1" }), "p1");
  const two = fake({ profiles: [{ profile: { id: "p1", display_name: "A" } }, { profile: { id: "p2", display_name: "B" } }] });
  await assert.rejects(resolveProfile(two, { adAccountId: "a1" }), /2 public profiles: A \(p1\); B \(p2\)/);
  await assert.rejects(resolveProfile(fake({ profiles: [] }), { adAccountId: "a1" }), /snap_list_profiles/);
  await assert.rejects(resolveProfile(fake({ fail: ["profiles"] }), { adAccountId: "a1" }), /no public profile could be found/);
});
