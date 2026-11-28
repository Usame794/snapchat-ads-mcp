import test from "node:test";
import assert from "node:assert/strict";
import { judgeBid, bidEstimateForSquad, bidEstimateForTargeting } from "../src/insights.js";

test("bid estimate: how the bid in use compares with Snap's range", () => {
  assert.equal(judgeBid(2, 3, 5, "SWIPES").verdict, "BELOW_RANGE");
  assert.equal(judgeBid(4, 3, 5, "SWIPES").verdict, "IN_RANGE");
  assert.equal(judgeBid(9, 3, 5, "SWIPES").verdict, "ABOVE_RANGE");
  assert.equal(judgeBid(null, 3, 5, "SWIPES").verdict, "NO_BID");
  assert.equal(judgeBid(4, 0, 0, "SWIPES").verdict, "UNKNOWN");
  assert.match(judgeBid(9, 3, 5, "IMPRESSIONS").note, /cap/, "an impressions bid is a cap");
  assert.match(judgeBid(2, 3, 5, "SWIPES").note, /target/, "other goals are targets");
});

test("bid estimate for an ad squad: reads Snap's documented endpoint, converts micro-currency, compares with the squad's bid", async () => {
  const calls = [];
  const client = {
    request: async (m, path) => { calls.push(`${m} ${path}`); return { bid_estimate: { ad_squad_id: "s1", optimization_goal: "SWIPES", bid_estimate_minimum: 8_000_000, bid_estimate_maximum: 9_000_000 } }; },
    getEntity: async () => ({ id: "s1", name: "Squad one", optimization_goal: "SWIPES", bid_micro: 2_000_000 }),
  };
  const r = await bidEstimateForSquad(client, "s1");
  assert.deepEqual(calls, ["GET /adsquads/s1/bid_estimate"]);
  assert.deepEqual([r.estimate_min, r.estimate_max, r.current_bid, r.verdict, r.name], [8, 9, 2, "BELOW_RANGE", "Squad one"]);
  assert.match(r.bid_means, /per swipe/);
});

test("bid estimate for planned targeting: posts the goal and targeting to the account endpoint and creates nothing", async () => {
  let seen;
  const client = { request: async (m, path, o) => { seen = { m, path, body: o.body }; return { bid_estimate: { optimization_goal: "IMPRESSIONS", bid_estimate_minimum: 8_000_000, bid_estimate_maximum: 9_000_000 } }; } };
  const r = await bidEstimateForTargeting(client, "acc1", { goal: "IMPRESSIONS", countries: ["sa"], minAge: 21, maxAge: 34 });
  assert.equal(seen.m, "POST");
  assert.equal(seen.path, "/adaccounts/acc1/bid_estimate");
  assert.equal(seen.body.optimization_goal, "IMPRESSIONS");
  assert.deepEqual(seen.body.targeting.geos, [{ country_code: "sa" }]);
  assert.deepEqual([r.estimate_min, r.estimate_max, r.verdict], [8, 9, "NO_BID"]);
  await assert.rejects(bidEstimateForTargeting(client, "acc1", { goal: "NOT_A_GOAL", countries: ["sa"] }), /goal must be one of/);
});
