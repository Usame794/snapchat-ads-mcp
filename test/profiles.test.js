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

test("profiles: when Snapchat offers no list, the ones already used by this account's creatives are found", async () => {
  const c = {
    async request() { return { adaccounts: [{ adaccount: { organization_id: "o1" } }] }; },
    async listPaged(path) {
      if (path.endsWith("/creatives")) return { items: [{ id: "c1", profile_properties: { profile_id: "pA" } }, { id: "c2", profile_properties: { profile_id: "pA" } }, { id: "c3", profile_properties: { profile_id: "pB" } }, { id: "c4" }], complete: true };
      throw new Error("404 Resource can not be found");
    },
  };
  const r = await listProfiles(c, { adAccountId: "a1" });
  assert.deepEqual(r.profiles.map((p) => [p.id, p.used_by_creatives]), [["pA", 2], ["pB", 1]]);
  assert.match(r.source, /existing creatives/);
  await assert.rejects(resolveProfile(c, { adAccountId: "a1" }), /2 public profiles: .*pA.*used by 2 creatives/);
  const one = { ...c, async listPaged(path) { if (path.endsWith("/creatives")) return { items: [{ profile_properties: { profile_id: "only" } }], complete: true }; throw new Error("404"); } };
  assert.equal(await resolveProfile(one, { adAccountId: "a1" }), "only");
});

test("profiles: the public_profiles spellings are tried before profiles", async () => {
  const tried = [];
  const c = { async request() { return { adaccounts: [{ adaccount: { organization_id: "o1" } }] }; }, async listPaged(path) { tried.push(path); if (path.endsWith("/organizations/o1/public_profiles")) return { items: [{ profile: { id: "p9", display_name: "TORA" } }], complete: true }; throw new Error("404"); } };
  const r = await listProfiles(c, { adAccountId: "a1" });
  assert.equal(r.profiles[0].id, "p9");
  assert.equal(tried[0], "/organizations/o1/public_profiles");
});
