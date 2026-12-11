import test from "node:test";
import assert from "node:assert/strict";
import { buildAdSquad, defaultAdType } from "../src/create.js";
import { buildAppCreative, buildLeadCreative, buildLeadForm } from "../src/lead-app-formats.js";
import { setup } from "./helpers/harness.js";

const env = { SNAP_LIMITS: "off" };
const go = async (t, name, args) => { const r = await t.twoStep(name, args); if (r.applied.error) throw new Error(`${name}: ${r.applied.error}`); return r.applied.data; };
const base = { campaignId: "c", name: "Squad one", dailyBudget: 20, bid: 2, countries: ["sa"], env };

test("ad squads: the goal and the ad type go together (Snap's table), and the type is set on the squad", () => {
  assert.equal(buildAdSquad({ ...base, optimizationGoal: "LEAD_FORM_SUBMISSIONS" }).child_ad_type, "LEAD_GENERATION");
  assert.equal(buildAdSquad({ ...base, optimizationGoal: "APP_INSTALLS" }).child_ad_type, "APP_INSTALL");
  assert.equal(buildAdSquad({ ...base, optimizationGoal: "STORY_OPENS" }).child_ad_type, "STORY");
  assert.equal(buildAdSquad({ ...base, optimizationGoal: "SWIPES" }).child_ad_type, "REMOTE_WEBPAGE", "what it was before");
  assert.equal(buildAdSquad({ ...base, pixelId: "px" }).child_ad_type, "REMOTE_WEBPAGE");
  assert.equal(buildAdSquad({ ...base, optimizationGoal: "SWIPES", childAdType: "STORY" }).child_ad_type, "STORY", "a Story squad for traffic");
  assert.equal(buildAdSquad({ ...base, optimizationGoal: "SWIPES", childAdType: "COLLECTION" }).child_ad_type, "COLLECTION");
  assert.equal(buildAdSquad({ ...base, optimizationGoal: "IMPRESSIONS", childAdType: "DEEP_LINK" }).child_ad_type, "DEEP_LINK");
  assert.equal(buildAdSquad({ ...base, optimizationGoal: "LANDING_PAGE_VIEW" }).pixel_id, undefined, "no pixel needed");
  assert.throws(() => buildAdSquad({ ...base, optimizationGoal: "LEAD_FORM_SUBMISSIONS", childAdType: "STORY" }), /cannot be used with STORY ads.*LEAD_GENERATION/);
  assert.throws(() => buildAdSquad({ ...base, optimizationGoal: "APP_INSTALLS", childAdType: "REMOTE_WEBPAGE" }), /cannot be used with REMOTE_WEBPAGE/);
  assert.throws(() => buildAdSquad({ ...base, optimizationGoal: "SWIPES", childAdType: "LENS" }), /ad_type must be one of/);
  assert.equal(defaultAdType("PIXEL_PURCHASE"), "REMOTE_WEBPAGE");
});

test("ad squads: point-radius targeting (circles), checked against Snap's limits", () => {
  const sq = buildAdSquad({ ...base, optimizationGoal: "SWIPES", circles: [{ latitude: 24.7, longitude: 46.7, radius: 5, unit: "KILOMETERS" }, { latitude: 21.5, longitude: 39.2, radius: 800 }] });
  assert.deepEqual(sq.targeting.locations, [{ circles: [{ latitude: 24.7, longitude: 46.7, radius: 5, unit: "KILOMETERS" }, { latitude: 21.5, longitude: 39.2, radius: 800 }], operation: "INCLUDE" }]);
  assert.throws(() => buildAdSquad({ ...base, optimizationGoal: "SWIPES", circles: [{ latitude: 24.7, longitude: 46.7, radius: 50 }] }), /between 96 and 100,000 meters/);
  assert.throws(() => buildAdSquad({ ...base, optimizationGoal: "SWIPES", circles: [{ latitude: 24.7, longitude: 46.7, radius: 101, unit: "KILOMETERS" }] }), /between 96 and 100,000 meters/);
  assert.throws(() => buildAdSquad({ ...base, optimizationGoal: "SWIPES", circles: [{ latitude: 95, longitude: 46.7, radius: 500 }] }), /latitude/);
});

test("lead form: Snap's form rules are checked before anything is sent", () => {
  const ok = buildLeadForm({ adAccountId: "a", name: "Form", title: "Sign up", description: "Tell us", fields: ["FIRST_NAME", "LAST_NAME", "PHONE_NUMBER"], questions: [{ type: "MULTIPLE_CHOICE_SINGLE_SELECTION", text: "Rent or own?", options: ["Rent", "Own"] }, { type: "TEXT", text: "Anything else?" }], privacyPolicyUrl: "https://example.com/privacy", legal: { title: "Terms", description: "I agree", consents: [{ text: "I agree" }] }, endPage: { call_to_action: "LEARN_MORE", url: "https://example.com/thanks" } });
  assert.equal(ok.form_fields.length, 5);
  assert.deepEqual(ok.form_fields[3], { type: "CUSTOM", custom_form_field_properties: { type: "MULTIPLE_CHOICE_SINGLE_SELECTION", description: "Rent or own?", multiple_choice_options: [{ choice_description: "Rent" }, { choice_description: "Own" }] } });
  assert.deepEqual(ok.legal_disclosures.consent_form_fields, [{ consent_description: "I agree", required: true }]);
  const f = { adAccountId: "a", name: "Form", title: "Sign up", description: "Tell us" };
  assert.throws(() => buildLeadForm({ ...f, fields: ["EMAIL"] }), /FIRST_NAME and LAST_NAME/);
  assert.throws(() => buildLeadForm({ ...f, fields: ["FIRST_NAME", "LAST_NAME"] }), /EMAIL or PHONE_NUMBER/);
  assert.throws(() => buildLeadForm({ ...f, fields: ["FIRST_NAME", "LAST_NAME", "EMAIL", "ADDRESS", "POSTAL_CODE"] }), /ADDRESS and POSTAL_CODE/);
  assert.throws(() => buildLeadForm({ ...f, title: "x".repeat(26), fields: ["FIRST_NAME", "LAST_NAME", "EMAIL"] }), /Snap allows 25/);
  assert.throws(() => buildLeadForm({ ...f, fields: ["FIRST_NAME", "LAST_NAME", "EMAIL"], questions: [{ type: "MULTIPLE_CHOICE_MULTI_SELECTION", text: "Q", options: ["only one"] }] }), /at least 2 options/);
  assert.throws(() => buildLeadForm({ ...f, fields: ["FIRST_NAME", "LAST_NAME", "EMAIL"], privacyPolicyUrl: "http://example.com" }), /https/);
});

test("lead creative and app creatives: the documented shapes", () => {
  const lead = buildLeadCreative({ adAccountId: "a", profileId: "p", mediaId: "m", name: "Lead", headline: "Join", brandName: "Brand", formId: "lf" });
  assert.deepEqual([lead.type, lead.lead_generation_form_id, lead.call_to_action, lead.profile_properties.profile_id, lead.shareable], ["LEAD_GENERATION", "lf", "SIGN_UP", "p", true]);
  assert.throws(() => buildLeadCreative({ adAccountId: "a", profileId: "p", mediaId: "m", name: "Lead", headline: "Join", brandName: "Brand", formId: "lf", callToAction: "SHOP_NOW" }), /call_to_action for a lead ad/);
  const app = buildAppCreative({ adAccountId: "a", profileId: "p", type: "APP_INSTALL", mediaId: "m", name: "App", headline: "Get it", brandName: "Brand", appName: "My App", iosAppId: "447188370", androidAppUrl: "com.example.app", iconMediaId: "ic" });
  assert.deepEqual(app.app_install_properties, { app_name: "My App", icon_media_id: "ic", ios_app_id: "447188370", android_app_url: "com.example.app" });
  assert.equal(app.call_to_action, "INSTALL_NOW");
  const deep = buildAppCreative({ adAccountId: "a", profileId: "p", type: "DEEP_LINK", mediaId: "m", name: "Deep", headline: "Open", brandName: "Brand", appName: "My App", iosAppId: "447188370", iconMediaId: "ic", deepLinkUri: "myapp://product/1", fallbackType: "WEB_SITE", fallbackUrl: "https://example.com/p/1" });
  assert.deepEqual([deep.type, deep.call_to_action, deep.deep_link_properties.deep_link_uri, deep.deep_link_properties.web_view_fallback_url], ["DEEP_LINK", "OPEN_APP", "myapp://product/1", "https://example.com/p/1"]);
  const x = { adAccountId: "a", profileId: "p", type: "APP_INSTALL", mediaId: "m", name: "App", headline: "Get it", brandName: "Brand", appName: "My App", iconMediaId: "ic" };
  assert.throws(() => buildAppCreative({ ...x }), /ios_app_id.*android_app_url/);
  assert.throws(() => buildAppCreative({ ...x, androidAppUrl: "not a play id" }), /Google Play id/);
  assert.throws(() => buildAppCreative({ ...x, iosAppId: "abc" }), /numeric App Store id/);
  assert.throws(() => buildAppCreative({ ...x, iosAppId: "447188370", iconMediaId: undefined }), /icon_media_id is required/);
  assert.throws(() => buildAppCreative({ ...x, iosAppId: "447188370", callToAction: "OPEN_APP" }), /call_to_action for a APP_INSTALL/);
  assert.throws(() => buildAppCreative({ ...x, type: "DEEP_LINK", iosAppId: "447188370" }), /deep_link_uri is required/);
});

test("through the tools: a lead form, then a lead creative, then a lead ad in a lead squad, all paused or inert", async () => {
  const t = await setup({ env: { SNAP_LIMITS: "off" } });
  const form = await go(t, "snap_create_lead_form", { name: "Brand new form", title: "Sign up", description: "Tell us about you", fields: ["FIRST_NAME", "LAST_NAME", "EMAIL"] });
  assert.ok(form.applied, JSON.stringify(form).slice(0, 300));
  const formId = form.lead_form_id;
  assert.ok(t.db.lead_generation_forms[formId], "the form exists in the ad account");
  const creative = await go(t, "snap_create_lead_creative", { media_id: "m1", name: "Lead creative", headline: "Join us", brand_name: "Brand", lead_form_id: formId });
  assert.ok(creative.applied, JSON.stringify(creative).slice(0, 300));
  assert.equal(t.db.creatives[creative.creative_id].type, "LEAD_GENERATION");
  assert.match((await t.call("snap_create_lead_creative", { media_id: "m1", name: "Lead creative", headline: "Join us", brand_name: "Brand", lead_form_id: "lf-missing" })).error, /not in this ad account/);
  const squad = await go(t, "snap_create_adsquad", { campaign_id: "c1", name: "Lead squad", daily_budget: 20, bid: 2, goal: "LEAD_FORM_SUBMISSIONS" });
  assert.ok(squad.applied || squad.adsquad_id, JSON.stringify(squad).slice(0, 300));
  const squadId = squad.adsquad_id ?? squad.id;
  const created = t.db.adsquads[squadId];
  assert.deepEqual([created.child_ad_type, created.optimization_goal, created.status], ["LEAD_GENERATION", "LEAD_FORM_SUBMISSIONS", "PAUSED"]);
  const ad = await go(t, "snap_create_ad", { creative_id: creative.creative_id, adsquad_id: squadId, name: "Lead ad" });
  assert.ok(ad.applied, JSON.stringify(ad).slice(0, 300));
  assert.deepEqual([t.db.ads[ad.ad_id].type, t.db.ads[ad.ad_id].status], ["LEAD_GENERATION", "PAUSED"]);
});

test("through the tools: an app install creative needs a READY icon, and a Story squad takes Story ads", async () => {
  const t = await setup({ env: { SNAP_LIMITS: "off" } });
  const app = await go(t, "snap_create_app_creative", { creative_type: "APP_INSTALL", media_id: "m1", icon_media_id: "sq1", name: "App creative", headline: "Get it", brand_name: "Brand", app_name: "My App", ios_app_id: "447188370" });
  assert.ok(app.applied, JSON.stringify(app).slice(0, 300));
  assert.equal(t.db.creatives[app.creative_id].app_install_properties.app_name, "My App");
  assert.match((await t.call("snap_create_app_creative", { creative_type: "APP_INSTALL", media_id: "m1", icon_media_id: "missing", name: "App creative", headline: "Get it", brand_name: "Brand", app_name: "My App", ios_app_id: "447188370" })).error, /not found|READY/i);
  const squad = await go(t, "snap_create_adsquad", { campaign_id: "c1", name: "Story squad", daily_budget: 20, bid: 2, goal: "SWIPES", ad_type: "STORY", circles: [{ latitude: 24.7, longitude: 46.7, radius: 3, unit: "KILOMETERS" }] });
  const created = t.db.adsquads[squad.adsquad_id ?? squad.id];
  assert.equal(created.child_ad_type, "STORY");
  assert.equal(created.targeting.locations[0].circles[0].radius, 3);
});

test("through the tools: putting a Story ad into a web link squad is flagged in the preview, with the fix", async () => {
  const t = await setup({ env: { SNAP_LIMITS: "off" }, world: undefined });
  t.db.creatives.story1 = { id: "story1", name: "Story", type: "COMPOSITE", ad_account_id: "acc-1" };
  t.db.adsquads.s1.child_ad_type = "REMOTE_WEBPAGE";
  const prev = await t.call("snap_create_ad", { creative_id: "story1", adsquad_id: "s1", name: "Story ad" });
  assert.match(prev.data.type_warning, /made for REMOTE_WEBPAGE ads.*ad_type STORY/);
});

test("the ad squad preview shows the places around which people are targeted, so the circle is what you approve", async () => {
  const t = await setup({ env: { SNAP_LIMITS: "off" } });
  const r = await t.call("snap_create_adsquad", { campaign_id: "c1", name: "Radius squad", daily_budget: 20, bid: 2, goal: "SWIPES", countries: ["sa"], circles: [{ latitude: 24.7136, longitude: 46.6753, radius: 5, unit: "KILOMETERS" }, { latitude: 21.5, longitude: 39.2, radius: 800 }] });
  const would = r.data?.would_create ?? r.preview?.data?.would_create ?? r.data?.preview?.would_create;
  assert.ok(would, JSON.stringify(r).slice(0, 400));
  assert.deepEqual(would.around_places, ["5 kilometers around 24.7136, 46.6753", "800 meters around 21.5, 39.2"]);
  const plain = await t.call("snap_create_adsquad", { campaign_id: "c1", name: "Plain squad", daily_budget: 20, bid: 2, goal: "SWIPES", countries: ["sa"] });
  const plainWould = plain.data?.would_create ?? plain.preview?.data?.would_create ?? plain.data?.preview?.would_create;
  assert.equal(plainWould.around_places, undefined, "no circles, no line");
});

test("a lead form always carries default_end_page (Snap error E25022 otherwise)", () => {
  const base = { adAccountId: "a", name: "F", title: "T", description: "D", fields: ["FIRST_NAME", "LAST_NAME", "PHONE_NUMBER"] };
  const plain = buildLeadForm(base);
  assert.equal(plain.default_end_page.headline, "Thanks for signing up");
  assert.equal(plain.end_page_properties, undefined);
  const custom = buildLeadForm({ ...base, endPage: { headline: "Thanks", description: "Call you soon" } });
  assert.deepEqual(custom.default_end_page, { headline: "Thanks", description: "Call you soon" });
  const button = buildLeadForm({ ...base, endPage: { call_to_action: "LEARN_MORE", url: "https://example.com" } });
  assert.equal(button.end_page_properties.call_to_action, "LEARN_MORE");
  assert.throws(() => buildLeadForm({ ...base, endPage: { call_to_action: "LEARN_MORE" } }), /both/);
});
