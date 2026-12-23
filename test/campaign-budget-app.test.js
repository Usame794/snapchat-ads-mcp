import test from "node:test";
import assert from "node:assert/strict";
import { buildCampaign, buildAdSquad, AD_SQUAD_GOALS, smartBudgetSettings, isSmartBudget } from "../src/create.js";

const APP = "85a0bfd4-2f0c-4797-bceb-b0a8375c5828";
const base = { campaignId: "c1", name: "Squad one", countries: ["us"], env: {} };

test("a campaign budget sets Smart Budgets fields", () => {
  const c = buildCampaign({ adAccountId: "a", name: "Top40", smartBudget: { dailyBudget: 50, goal: "SWIPES" }, env: {} });
  assert.equal(c.daily_budget_micro, 50_000_000);
  assert.equal(c.pacing_level, "CAMPAIGN");
  assert.deepEqual(c.shared_properties, { shared_optimization_goal: "SWIPES", shared_ad_squad_bid_strategy: "LOWEST_COST_WITH_MAX_BID" });
  assert.equal(c.status, "PAUSED");
});

test("a campaign budget needs a goal, at least 20, and not a catalog", () => {
  assert.throws(() => buildCampaign({ adAccountId: "a", name: "Top40", smartBudget: { dailyBudget: 50 }, env: {} }), /goal is required/);
  assert.throws(() => buildCampaign({ adAccountId: "a", name: "Top40", smartBudget: { dailyBudget: 10, goal: "SWIPES" }, env: {} }), /at least 20/);
  assert.throws(() => buildCampaign({ adAccountId: "a", name: "Top40", catalogId: "cat1", smartBudget: { dailyBudget: 50, goal: "SWIPES" }, env: {} }), /Dynamic Product Ads/);
});

test("pixel goal and target cost go into shared_properties", () => {
  const c = buildCampaign({ adAccountId: "a", name: "Top40", smartBudget: { dailyBudget: 50, goal: "PIXEL_PURCHASE", pixelId: "px", bidStrategy: "TARGET_COST", targetCost: 4, conversionWindow: "SWIPE_7DAY" }, env: {} });
  assert.equal(c.shared_properties.shared_pixel_id, "px");
  assert.equal(c.shared_properties.shared_ad_squad_bid_strategy, "TARGET_COST");
  assert.equal(c.shared_properties.target_cost_in_micro, 4_000_000);
  assert.throws(() => buildCampaign({ adAccountId: "a", name: "Top40", smartBudget: { dailyBudget: 50, goal: "PIXEL_PURCHASE", env: {} }, env: {} }), /pixel_id is required/);
});

test("a squad in a Smart Budgets campaign takes the campaign's goal and has no budget", () => {
  const camp = buildCampaign({ adAccountId: "a", name: "Top40", smartBudget: { dailyBudget: 50, goal: "SWIPES" }, env: {} });
  assert.equal(isSmartBudget(camp), true);
  const s = buildAdSquad({ ...base, bid: 1, smartBudgetCampaign: camp });
  assert.equal(s.optimization_goal, "SWIPES");
  assert.equal(s.daily_budget_micro, undefined);
  assert.equal(s.delivery_constraint, undefined);
  assert.throws(() => buildAdSquad({ ...base, bid: 1, dailyBudget: 25, smartBudgetCampaign: camp }), /own budget/);
  assert.equal(smartBudgetSettings(camp).dailyBudget, 50);
});

test("without a campaign budget a squad still needs its own", () => {
  assert.throws(() => buildAdSquad({ ...base, bid: 1 }), /daily_budget must be at least/);
});

test("app re-engagement: needs the Snap App ID, targets people with the app, event_sources set", () => {
  assert.ok(AD_SQUAD_GOALS.includes("APP_REENGAGE_PURCHASE") && AD_SQUAD_GOALS.includes("APP_REENGAGE_OPEN") && AD_SQUAD_GOALS.includes("APP_PURCHASE"));
  assert.throws(() => buildAdSquad({ ...base, dailyBudget: 25, bidStrategy: "AUTO_BID", optimizationGoal: "APP_REENGAGE_PURCHASE" }), /snap_app_id is required/);
  assert.throws(() => buildAdSquad({ ...base, dailyBudget: 25, bidStrategy: "AUTO_BID", optimizationGoal: "APP_REENGAGE_PURCHASE", snapAppId: "123" }), /UUID/);
  const s = buildAdSquad({ ...base, dailyBudget: 25, bid: 3, bidStrategy: "TARGET_COST", optimizationGoal: "APP_REENGAGE_PURCHASE", snapAppId: APP });
  assert.equal(s.child_ad_type, "DEEP_LINK");
  assert.deepEqual(s.event_sources, { MOBILE_APP: [APP] });
  assert.deepEqual(s.targeting.app_install_states, [{ state: "INSTALLED", snap_app_ids: [APP] }]);
  assert.equal(s.conversion_window, "SWIPE_7DAY");
  assert.equal(s.pixel_id, undefined);
});

test("re-engagement ads cannot be web link ads, and install state is only for re-engagement", () => {
  assert.throws(() => buildAdSquad({ ...base, dailyBudget: 25, bidStrategy: "AUTO_BID", optimizationGoal: "APP_REENGAGE_OPEN", snapAppId: APP, childAdType: "REMOTE_WEBPAGE" }), /cannot be used/);
  assert.throws(() => buildAdSquad({ ...base, dailyBudget: 25, bidStrategy: "AUTO_BID", optimizationGoal: "SWIPES", appInstallState: "INSTALLED" }), /only used with/);
});

test("catalog squad with app events: app goal plus Snap App ID, no pixel needed", () => {
  const s = buildAdSquad({ ...base, dailyBudget: 25, bidStrategy: "AUTO_BID", optimizationGoal: "APP_PURCHASE", snapAppId: APP, productSetId: "ps1", dpaMode: "prospecting", childAdType: "APP_INSTALL" });
  assert.deepEqual(s.product_properties, { product_set_id: "ps1" });
  assert.deepEqual(s.event_sources, { MOBILE_APP: [APP] });
  assert.throws(() => buildAdSquad({ ...base, dailyBudget: 25, bidStrategy: "AUTO_BID", optimizationGoal: "SWIPES", productSetId: "ps1", dpaMode: "prospecting" }), /catalog ad squad needs/);
});

test("measurement_spec: app ids go on the campaign and are checked", async () => {
  const { buildMeasurementSpec } = await import("../src/create.js");
  const c = buildCampaign({ adAccountId: "a", name: "App camp", objective: "APP_PROMOTION", measurementSpec: { iosAppId: "324684580", androidAppUrl: "com.spotify.music" }, env: {} });
  assert.deepEqual(c.measurement_spec, { ios_app_id: "324684580", android_app_url: "com.spotify.music" });
  assert.equal(buildCampaign({ adAccountId: "a", name: "No app", env: {} }).measurement_spec, undefined);
  assert.equal(buildMeasurementSpec({}), undefined);
  assert.throws(() => buildMeasurementSpec({ iosAppId: "abc" }), /digits only/);
  assert.throws(() => buildMeasurementSpec({ androidAppUrl: "not a package" }), /package name/);
});

test("lifetime budget: squad or campaign field, same value rejected, no lifetime budget rejected", async () => {
  const { planLifetimeBudget, planBudget } = await import("../src/changes.js");
  assert.deepEqual(planLifetimeBudget({ id: "s", lifetime_budget_micro: 100e6 }, 150).patch, { lifetime_budget_micro: 150e6 });
  assert.deepEqual(planLifetimeBudget({ id: "c", lifetime_spend_cap_micro: 500e6 }, 400).patch, { lifetime_spend_cap_micro: 400e6 });
  assert.match(planLifetimeBudget({ id: "c", lifetime_spend_cap_micro: 500e6 }, 400).note, /1\.1 times/);
  assert.throws(() => planLifetimeBudget({ id: "s", lifetime_budget_micro: 100e6 }, 100), /already/);
  assert.throws(() => planLifetimeBudget({ id: "s", daily_budget_micro: 10e6 }, 100), /no lifetime budget/);
  assert.deepEqual(planBudget({ id: "c", daily_budget_micro: 50e6, pacing_level: "CAMPAIGN" }, 60, {}).patch, { daily_budget_micro: 60e6 });
});

test("a squad with a lifetime budget needs an end time and sets LIFETIME_BUDGET", () => {
  const s = buildAdSquad({ ...base, bid: 1, optimizationGoal: "SWIPES", lifetimeBudget: 300, endTime: "2099-01-01T00:00:00Z", now: "2098-12-01T00:00:00Z" });
  assert.equal(s.delivery_constraint, "LIFETIME_BUDGET");
  assert.equal(s.lifetime_budget_micro, 300e6);
  assert.equal(s.daily_budget_micro, undefined);
  assert.equal(s.end_time, "2099-01-01T00:00:00.000Z");
  assert.throws(() => buildAdSquad({ ...base, bid: 1, optimizationGoal: "SWIPES", lifetimeBudget: 300 }), /end_time/);
  assert.throws(() => buildAdSquad({ ...base, bid: 1, optimizationGoal: "SWIPES", lifetimeBudget: 300, dailyBudget: 20, endTime: "2099-01-01T00:00:00Z" }), /not both/);
  assert.throws(() => buildAdSquad({ ...base, bid: 1, optimizationGoal: "SWIPES", lifetimeBudget: 300, endTime: "2000-01-01T00:00:00Z" }), /after the start/);
});

test("app sign-up and add-to-cart goals; promotion_type on app campaigns", () => {
  const sq = buildAdSquad({ ...base, dailyBudget: 25, bidStrategy: "AUTO_BID", optimizationGoal: "APP_SIGNUP", snapAppId: APP });
  assert.equal(sq.child_ad_type, "APP_INSTALL");
  assert.equal(sq.conversion_window, undefined);
  assert.deepEqual(sq.event_sources, { MOBILE_APP: [APP] });
  assert.equal(buildAdSquad({ ...base, dailyBudget: 25, bidStrategy: "AUTO_BID", optimizationGoal: "APP_ADD_TO_CART" }).optimization_goal, "APP_ADD_TO_CART");
  const c = buildCampaign({ adAccountId: "a", name: "App camp", objective: "APP_PROMOTION", promotionType: "APP_INSTALL", env: {} });
  assert.deepEqual(c.objective_v2_properties, { objective_v2_type: "APP_PROMOTION", promotion_type: "APP_INSTALL" });
  assert.throws(() => buildCampaign({ adAccountId: "a", name: "Web camp", objective: "SALES", promotionType: "APP_INSTALL", env: {} }), /APP_PROMOTION/);
  assert.throws(() => buildCampaign({ adAccountId: "a", name: "Bad one", objective: "APP_PROMOTION", promotionType: "X", env: {} }), /promotion_type must be/);
});
