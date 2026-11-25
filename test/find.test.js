import test from "node:test";
import assert from "node:assert/strict";
import { findByName, normalize, matchesAll } from "../src/find.js";
import { pickAccount } from "../src/oauth.js";
import { setup } from "./helpers/harness.js";

test("normalize: case, accents, spaces and Arabic letter variants do not hide a match", () => {
  assert.equal(normalize("  Café   RAMADAN "), "cafe ramadan");
  assert.equal(normalize("أحمد"), normalize("احمد"));
  assert.equal(normalize("إسلام"), normalize("اسلام"));
  assert.equal(normalize("مدرسة"), normalize("مدرسه"));
  assert.ok(matchesAll("Ramadan KSA - Men Watch", ["ksa", "ramadan"]), "any order");
  assert.ok(!matchesAll("Ramadan KSA", ["ksa", "eid"]));
});

function fakeClient({ campaigns = [], adsquads = [], ads = [], incomplete = [] } = {}) {
  const data = { campaign: campaigns, adsquad: adsquads, ad: ads };
  return {
    async listPaged(path, entity) {
      return { items: data[entity].map((x) => ({ [entity]: x })), complete: !incomplete.includes(entity), reason: "page limit" };
    },
  };
}
const C = [{ id: "c1", name: "Ramadan KSA", status: "ACTIVE" }, { id: "c2", name: "Eid sale", status: "PAUSED" }, { id: "c3", name: "ramadan UAE", status: "PAUSED" }];
const S = [{ id: "s1", name: "Men Ramadan 25", status: "ACTIVE", campaign_id: "c1", daily_budget_micro: 40e6 }, { id: "s2", name: "Women Eid", status: "PAUSED", campaign_id: "c2" }];
const A = [{ id: "a1", name: "Video Ramadan", status: "ACTIVE", ad_squad_id: "s1" }];

test("find: searches campaigns and ad squads by words, shows parents and budget; names that start with the words come first, then active before paused", async () => {
  const r = await findByName(fakeClient({ campaigns: C, adsquads: S, ads: A }), { adAccountId: "acc", query: "ramadan" });
  assert.deepEqual(r.items.map((x) => x.id), ["c1", "c3", "s1"], "starts-with first (active before paused); ads are not searched unless asked");
  const sq = r.items.find((x) => x.id === "s1");
  assert.equal(sq.campaign, "Ramadan KSA");
  assert.equal(sq.daily_budget, 40);
  assert.equal(r.total_matching, 3);
});

test("find: ads on request with their ad squad and campaign, the status filter, a single hit says which id to use, an id works", async () => {
  const c = fakeClient({ campaigns: C, adsquads: S, ads: A });
  const ads = await findByName(c, { adAccountId: "acc", query: "video", types: ["ad", "adsquad", "campaign"] });
  assert.equal(ads.items.length, 1);
  assert.deepEqual([ads.items[0].adsquad, ads.items[0].campaign], ["Men Ramadan 25", "Ramadan KSA"]);
  assert.deepEqual(ads.next, { use_this_id: "a1", type: "ad" });
  const paused = await findByName(c, { adAccountId: "acc", query: "ramadan", status: "PAUSED" });
  assert.deepEqual(paused.items.map((x) => x.id), ["c3"]);
  assert.equal((await findByName(c, { adAccountId: "acc", query: "s2" })).items[0].id, "s2");
  assert.equal((await findByName(c, { adAccountId: "acc", query: "nothing like this" })).returned, 0);
});

test("find: a cut-off list is reported, empty text and a bad type list are refused, the limit is applied", async () => {
  const r = await findByName(fakeClient({ campaigns: C, adsquads: S, incomplete: ["adsquad"] }), { adAccountId: "acc", query: "ramadan", limit: 1 });
  assert.ok(r.notes.some((n) => /incomplete/.test(n)) && r.notes.some((n) => /showing the first 1/.test(n)));
  assert.equal(r.items.length, 1);
  await assert.rejects(findByName(fakeClient(), { adAccountId: "acc", query: "   " }), /search for/);
  await assert.rejects(findByName(fakeClient(), { adAccountId: "acc", query: "x", types: ["nope"] }), /types must include/);
});

test("pickAccount: by id, by exact name, by words; several matches are returned as candidates; none is none", () => {
  const acc = [{ id: "1", name: "Zyros" }, { id: "2", name: "Zyros Home" }, { id: "3", name: "Zyros Home new" }, { id: "4", name: "Sa3at.Com" }];
  assert.equal(pickAccount(acc, { id: "4" }).chosen.name, "Sa3at.Com");
  assert.deepEqual(pickAccount(acc, { id: "99" }), { none: true });
  assert.equal(pickAccount(acc, { name: "zyros" }).chosen.id, "1", "an exact name wins over longer names");
  assert.equal(pickAccount(acc, { name: "home new" }).chosen.id, "3");
  assert.deepEqual(pickAccount(acc, { name: "home" }).candidates.map((a) => a.id), ["2", "3"]);
  assert.deepEqual(pickAccount(acc, { name: "unknown" }), { none: true });
  assert.deepEqual(pickAccount(acc, {}), { none: true });
});

test("snap_find through the server: finds by name, and by name only within the ad account", async () => {
  const h = await setup();
  const r = await h.call("snap_find", { query: "squad s2" });
  assert.equal(r.data.items[0].id, "s2");
  assert.equal(r.data.items[0].campaign, "Campaign c1");
  const none = await h.call("snap_find", { query: "zzzz" });
  assert.equal(none.data.returned, 0);
});
