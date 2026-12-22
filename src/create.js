// Creating a campaign from scratch and uploading media files. Everything is created PAUSED / unattached.
import { openSync, closeSync, readSync, readFileSync, statSync } from "node:fs";
import { checkStrategyGoal } from "./bid-strategy.js";
import { basename, extname } from "node:path";
import { logChange } from "./changes.js";
import { checkBid, checkDailyBudget, loadPolicy } from "./policy.js";
import { productAudiences } from "./catalog-ads.js";

const OBJECTIVES = ["SALES", "TRAFFIC", "AWARENESS", "ENGAGEMENT", "LEADS", "APP_PROMOTION"];
const startIn = (minutes) => new Date(Date.now() + minutes * 60_000).toISOString();

// Smart Budgets (Snap's name for campaign budget optimization): the budget sits on the campaign and Snap spreads it over the ad squads.
// Snap: "currently not with Dynamic Ads", a campaign daily budget of at least 20 (account currency), and the goal, bid strategy and
// conversion window are set once on the campaign and mirrored by every ad squad in it.
export const SMART_BUDGET_MIN_DAILY = 20;
const SHARED_BID = { LOWEST_COST_WITH_MAX_BID: "LOWEST_COST_WITH_MAX_BID", TARGET_COST: "TARGET_COST", AUTO_BID: "AUTOBID" };
const SQUAD_BID = { LOWEST_COST_WITH_MAX_BID: "LOWEST_COST_WITH_MAX_BID", TARGET_COST: "TARGET_COST", AUTOBID: "AUTO_BID", AUTO_BID: "AUTO_BID" };
export const isSmartBudget = (campaign) => campaign?.pacing_level === "CAMPAIGN";

function buildSmartBudget({ dailyBudget, goal, bidStrategy = "LOWEST_COST_WITH_MAX_BID", pixelId, conversionWindow, targetCost, snapAppId, catalogId, env }) {
  if (catalogId) throw new Error("Snap does not offer a campaign budget (Smart Budgets) on catalog (Dynamic Product Ads) campaigns. Give each ad squad its own budget instead.");
  if (!(dailyBudget >= SMART_BUDGET_MIN_DAILY)) throw new Error(`A campaign budget must be at least ${SMART_BUDGET_MIN_DAILY} a day (account currency)`);
  checkDailyBudget(loadPolicy(env), { value: dailyBudget, what: "campaign daily_budget" });
  if (!goal) throw new Error("goal is required with a campaign budget: every ad squad in the campaign uses it (for example PIXEL_PURCHASE, APP_INSTALLS, SWIPES)");
  if (!AD_SQUAD_GOALS.includes(goal)) throw new Error(`goal must be one of ${AD_SQUAD_GOALS.join(", ")}`);
  if (!SHARED_BID[bidStrategy]) throw new Error("bid_strategy must be LOWEST_COST_WITH_MAX_BID, TARGET_COST or AUTO_BID");
  checkStrategyGoal(bidStrategy, goal);
  if (goal.startsWith("PIXEL_") && !pixelId) throw new Error(`pixel_id is required for the goal ${goal} (or set SNAP_PIXEL_ID)`);
  if (bidStrategy === "TARGET_COST" && !(targetCost > 0)) throw new Error("target_cost is required with TARGET_COST: the cost per result you aim for, in account currency");
  if (bidStrategy !== "TARGET_COST" && targetCost != null) throw new Error("target_cost is only used with TARGET_COST");
  if (conversionWindow && !["SWIPE_7DAY", "SWIPE_28DAY_VIEW_1DAY"].includes(conversionWindow)) throw new Error("conversion_window must be SWIPE_7DAY or SWIPE_28DAY_VIEW_1DAY");
  return {
    daily_budget_micro: Math.round(dailyBudget * 1_000_000),
    pacing_level: "CAMPAIGN",
    shared_properties: {
      shared_optimization_goal: goal,
      shared_ad_squad_bid_strategy: SHARED_BID[bidStrategy],
      ...(pixelId && goal.startsWith("PIXEL_") ? { shared_pixel_id: pixelId } : {}),
      ...(conversionWindow && (goal.startsWith("PIXEL_") || /^APP_(PURCHASE|REENGAGE)/.test(goal)) ? { shared_conversion_window: conversionWindow } : {}),
      ...(bidStrategy === "TARGET_COST" ? { target_cost_in_micro: Math.round(targetCost * 1_000_000) } : {}),
    },
  };
}

// What a Smart Budgets campaign hands to every ad squad in it (read back from the campaign Snap holds).
export function smartBudgetSettings(campaign) {
  const sp = campaign.shared_properties ?? {};
  return {
    goal: sp.shared_optimization_goal,
    bidStrategy: SQUAD_BID[sp.shared_ad_squad_bid_strategy],
    pixelId: sp.shared_pixel_id,
    conversionWindow: sp.shared_conversion_window,
    targetCost: sp.target_cost_in_micro != null ? sp.target_cost_in_micro / 1_000_000 : undefined,
    dailyBudget: campaign.daily_budget_micro != null ? campaign.daily_budget_micro / 1_000_000 : undefined,
  };
}

// Snap: measurement_spec says which apps to track installs and post-install events for. Needed for app install, deep link and
// re-engagement style campaigns. ios_app_id is the App Store id (digits); android_app_url is the Google Play package name.
export function buildMeasurementSpec({ iosAppId, androidAppUrl } = {}) {
  if (iosAppId == null && androidAppUrl == null) return undefined;
  const spec = {};
  if (iosAppId != null) {
    if (!/^\d{3,15}$/.test(String(iosAppId))) throw new Error("ios_app_id is the App Store id, digits only (for example 324684580)");
    spec.ios_app_id = String(iosAppId);
  }
  if (androidAppUrl != null) {
    if (!/^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z0-9_]+)+$/.test(androidAppUrl)) throw new Error("android_app_url is the Google Play package name (for example com.spotify.music)");
    spec.android_app_url = androidAppUrl;
  }
  return spec;
}

export const PROMOTION_TYPES = ["APP_INSTALL", "APP_REENGAGEMENT"];
export function buildCampaign({ adAccountId, name, objective = "SALES", catalogId, smartBudget, measurementSpec, promotionType, now = startIn(10), env = process.env }) {
  const n = String(name ?? "").trim();
  if (n.length < 3) throw new Error("name must be at least 3 characters");
  if (!OBJECTIVES.includes(objective)) throw new Error(`objective must be one of ${OBJECTIVES.join(", ")}`);
  if (catalogId && objective !== "SALES") throw new Error("A catalog (Dynamic Product Ads) campaign must have the SALES objective");
  if (catalogId && !/^[A-Za-z0-9_-]{1,64}$/.test(catalogId)) throw new Error("catalog_id must be an id");
  if (promotionType && !PROMOTION_TYPES.includes(promotionType)) throw new Error(`promotion_type must be ${PROMOTION_TYPES.join(" or ")}`);
  if (promotionType && objective !== "APP_PROMOTION") throw new Error("promotion_type is only for the APP_PROMOTION objective");
  return {
    ad_account_id: adAccountId,
    name: n,
    status: "PAUSED",
    start_time: now,
    buy_model: "AUCTION",
    objective_v2_properties: { objective_v2_type: objective, ...(promotionType ? { promotion_type: promotionType } : {}) },
    ...(catalogId ? { product_properties: { catalog_id: catalogId } } : {}),
    ...(smartBudget ? buildSmartBudget({ ...smartBudget, catalogId, env }) : {}),
    ...(buildMeasurementSpec(measurementSpec) ? { measurement_spec: buildMeasurementSpec(measurementSpec) } : {}),
  };
}

export async function createCampaign({ client, campaign, logFile }) {
  const created = await client.createEntity("campaign", campaign);
  logChange({ entity: "campaign_create", id: created.id, change: `created PAUSED campaign "${campaign.name}"` }, logFile);
  return created;
}

const MEDIA_TYPES = { ".mp4": "VIDEO", ".mov": "VIDEO", ".jpg": "IMAGE", ".jpeg": "IMAGE", ".png": "IMAGE" };
export const SIMPLE_UPLOAD_MAX = 32 * 1024 * 1024; // Snap's simple upload limit
export const CHUNK_BYTES = 30 * 1024 * 1024; // each chunk must be <= 32 MB
export const MAX_UPLOAD_BYTES = 1024 * 1024 * 1024; // 32 chunks


export function inspectMediaFile(filePath, stat = statSync) {
  const ext = extname(filePath).toLowerCase();
  const type = MEDIA_TYPES[ext];
  if (!type) throw new Error(`Unsupported file type "${ext}". Use .mp4, .mov, .jpg, .jpeg or .png`);
  let size;
  try {
    size = stat(filePath).size;
  } catch {
    throw new Error(`File not found: ${filePath}`);
  }
  if (size === 0) throw new Error("File is empty");
  if (size > MAX_UPLOAD_BYTES) throw new Error(`File is ${(size / 1048576).toFixed(1)} MB; the maximum is 1 GB. Compress it first.`);
  return { type, size, fileName: basename(filePath) };
}

function readChunk(filePath, start, length) {
  const fd = openSync(filePath, "r");
  try {
    const buf = Buffer.alloc(length);
    const n = readSync(fd, buf, 0, length, start);
    return buf.subarray(0, n);
  } finally {
    closeSync(fd);
  }
}

// Files over 32 MB: INIT, then one ADD per chunk, then FINALIZE.
async function uploadChunked({ client, mediaId, filePath, info }) {
  const parts = Math.ceil(info.size / CHUNK_BYTES);
  const init = new FormData();
  init.append("file_name", info.fileName);
  init.append("file_size", String(info.size));
  init.append("number_of_parts", String(parts));
  const started = await client.upload(`/media/${mediaId}/multipart-upload-v2?action=INIT`, init);
  if (!started.upload_id || !started.add_path || !started.finalize_path) throw new Error(`Chunked upload INIT returned no upload_id/paths: ${JSON.stringify(started).slice(0, 200)}`);
  for (let i = 0; i < parts; i++) {
    const form = new FormData();
    form.append("upload_id", started.upload_id);
    form.append("part_number", String(i + 1));
    form.append("file", new Blob([readChunk(filePath, i * CHUNK_BYTES, CHUNK_BYTES)]), `${info.fileName}.part${i + 1}`);
    await client.upload(started.add_path, form, { absolute: true });
  }
  const fin = new FormData();
  fin.append("upload_id", started.upload_id);
  await client.upload(started.finalize_path, fin, { absolute: true });
  return parts;
}

// 1) create the media entity  2) upload the bytes (simple or chunked). The media then processes asynchronously (poll snap_get_media).
export async function uploadMedia({ client, adAccountId, filePath, name, logFile }) {
  const info = inspectMediaFile(filePath);
  const label = (name ?? info.fileName).trim();
  const media = await client.createEntity("media", { ad_account_id: adAccountId, name: label, type: info.type });
  let parts = 1;
  try {
    if (info.size <= SIMPLE_UPLOAD_MAX) {
      const form = new FormData();
      form.append("file", new Blob([readFileSync(filePath)]), info.fileName);
      await client.upload(`/media/${media.id}/upload`, form);
    } else {
      parts = await uploadChunked({ client, mediaId: media.id, filePath, info });
    }
  } catch (e) {
    logChange({ entity: "media_upload", id: media.id, change: `upload FAILED: ${e.message}` }, logFile);
    throw new Error(`${e.message}. The media entity ${media.id} was created but the upload did not complete; retry with another file or ignore it.`);
  }
  logChange({ entity: "media_upload", id: media.id, change: `uploaded ${info.fileName} (${info.type}, ${info.size} bytes, ${parts} part${parts > 1 ? "s" : ""})` }, logFile);
  return { media_id: media.id, type: info.type, bytes: info.size, parts };
}

// The targeting part of an ad squad. Shared by buildAdSquad and the audience-size check, so both apply the same rules.
export function buildTargeting({ countries, minAge, maxAge, gender, interests, osType, excludeSegmentIds, includeSegmentIds, productSetId, dpaMode, audienceDays, circles, appInstallState, snapAppId }) {
  if (!Array.isArray(countries) || !countries.length) throw new Error("countries is required: give 2-letter codes such as [\"us\"], or set SNAP_DEFAULT_COUNTRY");
  const geos = countries.map((c) => String(c).trim().toLowerCase());
  if (!geos.length || geos.some((c) => !/^[a-z]{2}$/.test(c))) throw new Error("countries must be 2-letter codes");
  const targeting = { regulated_content: false, geos: geos.map((country_code) => ({ country_code })) };
  if (minAge != null || maxAge != null || gender) {
    const demo = { operation: "INCLUDE" };
    if (minAge != null) demo.min_age = String(minAge);
    if (maxAge != null) demo.max_age = String(maxAge);
    if (gender) demo.gender = gender;
    targeting.demographics = [demo];
  }
  if (interests?.length) {
    if (interests.some((i) => !/^[A-Z]{2,4}_\d+$/.test(i))) throw new Error("interest ids look like SLC_11");
    targeting.interests = [{ category_id: interests, operation: "INCLUDE" }];
  }
  if (osType) {
    if (!["iOS", "ANDROID"].includes(osType)) throw new Error("os_type must be iOS or ANDROID");
    targeting.devices = [{ os_type: osType, operation: "INCLUDE" }];
  }
  if (productSetId) {
    if (!dpaMode) throw new Error("dpa_mode is required with a product set: retargeting or prospecting");
    targeting.product_audiences = productAudiences({ mode: dpaMode, productSetId, days: audienceDays });
  } else if (dpaMode) {
    throw new Error("dpa_mode needs a product_set_id");
  }
  // Point-radius targeting (Snap: up to 500 circles, radius 96 m to 100,000 m): reach people around given places inside the countries.
  if (circles?.length) {
    if (circles.length > 500) throw new Error("At most 500 circles");
    const list = circles.map((c, i) => {
      const lat = Number(c.latitude);
      const lon = Number(c.longitude);
      const unit = c.unit ?? "METERS";
      if (!(lat >= -90 && lat <= 90) || !(lon >= -180 && lon <= 180)) throw new Error(`circle ${i + 1}: latitude must be between -90 and 90 and longitude between -180 and 180`);
      if (!["METERS", "KILOMETERS", "FEET", "MILES"].includes(unit)) throw new Error(`circle ${i + 1}: unit must be METERS, KILOMETERS, FEET or MILES`);
      const meters = Number(c.radius) * { METERS: 1, KILOMETERS: 1000, FEET: 0.3048, MILES: 1609.344 }[unit];
      if (!(meters >= 96 && meters <= 100000)) throw new Error(`circle ${i + 1}: the radius must be between 96 and 100,000 meters (about 0.06 to 62 miles)`);
      return { latitude: lat, longitude: lon, radius: Number(c.radius), ...(c.unit ? { unit } : {}) };
    });
    targeting.locations = [{ circles: list, operation: "INCLUDE" }];
  }
  // Snap: App Install State targeting is required for the re-engagement goals (people who have the app).
  if (appInstallState) targeting.app_install_states = [{ state: appInstallState, snap_app_ids: [snapAppId] }];
  const segments = [];
  if (includeSegmentIds?.length) segments.push({ segment_id: includeSegmentIds, operation: "INCLUDE" });
  if (excludeSegmentIds?.length) segments.push({ segment_id: excludeSegmentIds, operation: "EXCLUDE" });
  if (segments.length) targeting.segments = segments;
  return targeting;
}

// Goals this builder supports, all for web (link) ads: sales-type goals need a pixel; reach, traffic and video-view goals do not.
export const AD_SQUAD_GOALS = ["PIXEL_PURCHASE", "PIXEL_ADD_TO_CART", "PIXEL_PAGE_VIEW", "PIXEL_SIGNUP", "SWIPES", "IMPRESSIONS", "VIDEO_VIEWS", "VIDEO_VIEWS_15_SEC", "LANDING_PAGE_VIEW", "STORY_OPENS", "LEAD_FORM_SUBMISSIONS", "APP_INSTALLS", "APP_PURCHASE", "APP_SIGNUP", "APP_ADD_TO_CART", "APP_REENGAGE_OPEN", "APP_REENGAGE_PURCHASE"];

// The ad types an ad squad can hold (Snap's child_ad_type) and, for each goal, the ones Snap allows (Snap's "Squad Optimization Goal Per Ad
// Type" table). A Story, Collection, App Install, Deep Link or Lead Generation ad can only go into a squad made for that type.
export const SQUAD_AD_TYPES = ["REMOTE_WEBPAGE", "SNAP_AD", "STORY", "COLLECTION", "APP_INSTALL", "DEEP_LINK", "LEAD_GENERATION"];
export const GOAL_AD_TYPES = {
  IMPRESSIONS: ["SNAP_AD", "APP_INSTALL", "COLLECTION", "DEEP_LINK", "LEAD_GENERATION", "REMOTE_WEBPAGE", "STORY"],
  SWIPES: ["APP_INSTALL", "COLLECTION", "DEEP_LINK", "LEAD_GENERATION", "REMOTE_WEBPAGE", "STORY"],
  APP_INSTALLS: ["APP_INSTALL", "COLLECTION", "DEEP_LINK", "STORY"],
  VIDEO_VIEWS: ["SNAP_AD", "APP_INSTALL", "COLLECTION", "DEEP_LINK", "STORY", "LEAD_GENERATION", "REMOTE_WEBPAGE"],
  VIDEO_VIEWS_15_SEC: ["SNAP_AD", "APP_INSTALL", "COLLECTION", "DEEP_LINK", "STORY", "LEAD_GENERATION", "REMOTE_WEBPAGE"],
  STORY_OPENS: ["STORY", "SNAP_AD", "REMOTE_WEBPAGE", "APP_INSTALL"],
  PIXEL_PAGE_VIEW: ["COLLECTION", "DEEP_LINK", "REMOTE_WEBPAGE", "STORY"],
  PIXEL_ADD_TO_CART: ["COLLECTION", "DEEP_LINK", "REMOTE_WEBPAGE", "STORY"],
  PIXEL_PURCHASE: ["COLLECTION", "DEEP_LINK", "REMOTE_WEBPAGE", "STORY"],
  PIXEL_SIGNUP: ["COLLECTION", "DEEP_LINK", "REMOTE_WEBPAGE", "STORY"],
  LANDING_PAGE_VIEW: ["COLLECTION", "DEEP_LINK", "REMOTE_WEBPAGE", "STORY"],
  LEAD_FORM_SUBMISSIONS: ["LEAD_GENERATION"],
  // Snap's table: the app goals. Re-engagement ads open the app, so they are deep link, collection or (tileless) story ads.
  APP_PURCHASE: ["APP_INSTALL", "COLLECTION", "DEEP_LINK", "STORY"],
  // Per Snap's goal table (APP_SIGNUP and APP_ADD_TO_CART rows read from a summary of it; Snap rejects a wrong pair with a clear error).
  APP_SIGNUP: ["APP_INSTALL", "COLLECTION", "DEEP_LINK", "STORY"],
  APP_ADD_TO_CART: ["APP_INSTALL", "COLLECTION", "DEEP_LINK", "STORY"],
  APP_REENGAGE_OPEN: ["DEEP_LINK", "COLLECTION", "STORY"],
  APP_REENGAGE_PURCHASE: ["DEEP_LINK", "COLLECTION", "STORY"],
};
// The ad type a squad gets when none is asked for: the one its goal implies, else a web link ad (what this builder always made before).
const DEFAULT_AD_TYPE = { LEAD_FORM_SUBMISSIONS: "LEAD_GENERATION", APP_INSTALLS: "APP_INSTALL", STORY_OPENS: "STORY", APP_PURCHASE: "APP_INSTALL", APP_SIGNUP: "APP_INSTALL", APP_ADD_TO_CART: "APP_INSTALL", APP_REENGAGE_OPEN: "DEEP_LINK", APP_REENGAGE_PURCHASE: "DEEP_LINK" };
export const REENGAGE_GOALS = ["APP_REENGAGE_OPEN", "APP_REENGAGE_PURCHASE"];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const defaultAdType = (goal) => DEFAULT_AD_TYPE[goal] ?? "REMOTE_WEBPAGE";

// A new ad squad from a few choices. Always PAUSED. Defaults suit web purchase squads.
export function buildAdSquad({ campaignId, name, dailyBudget, bid, bidStrategy = "LOWEST_COST_WITH_MAX_BID", pixelId, countries, minAge, maxAge, gender, interests, osType, excludeSegmentIds, includeSegmentIds, conversionWindow = "SWIPE_7DAY", optimizationGoal = "PIXEL_PURCHASE", childAdType, circles, productSetId, dpaMode, audienceDays, snapAppId, appInstallState, smartBudgetCampaign, lifetimeBudget, endTime, now = startIn(10), env = process.env }) {
  const policy = loadPolicy(env);
  const n = String(name ?? "").trim();
  if (n.length < 3) throw new Error("name must be at least 3 characters");
  // In a campaign with a campaign budget (Smart Budgets) the goal, bid strategy, conversion window and pixel come from the campaign and
  // Snap sets the squad's budget, so none of those are taken from the caller.
  const smart = smartBudgetCampaign ? smartBudgetSettings(smartBudgetCampaign) : null;
  if (smart) {
    if (dailyBudget != null) throw new Error("This campaign has its own budget (Smart Budgets), so an ad squad in it takes no daily_budget. Leave it out.");
    optimizationGoal = smart.goal;
    bidStrategy = smart.bidStrategy ?? bidStrategy;
    conversionWindow = smart.conversionWindow ?? conversionWindow;
    pixelId = smart.pixelId ?? pixelId;
    if (bidStrategy === "TARGET_COST" && bid == null) bid = smart.targetCost;
    if (productSetId) throw new Error("Snap does not offer a campaign budget (Smart Budgets) with catalog ads");
  } else if (lifetimeBudget != null) {
    // Snap: a lifetime budget needs a start and an end time, and cannot be mixed with a daily budget.
    if (dailyBudget != null) throw new Error("Give daily_budget or lifetime_budget, not both");
    if (!(lifetimeBudget > 0)) throw new Error("lifetime_budget must be greater than 0");
    if (!endTime || Number.isNaN(Date.parse(endTime))) throw new Error("end_time (ISO date and time) is required with lifetime_budget");
    if (Date.parse(endTime) <= Date.parse(now)) throw new Error("end_time must be after the start");
  } else {
    if (!(dailyBudget >= policy.minDailyBudget)) throw new Error(`daily_budget must be at least ${policy.minDailyBudget} (account currency)`);
    checkDailyBudget(policy, { value: dailyBudget, what: "daily_budget" });
  }
  if (!["LOWEST_COST_WITH_MAX_BID", "AUTO_BID", "TARGET_COST"].includes(bidStrategy)) throw new Error("bid_strategy must be LOWEST_COST_WITH_MAX_BID (a max bid), TARGET_COST (a target cost per result) or AUTO_BID (no bid)");
  const carriesBid = bidStrategy !== "AUTO_BID";
  if (carriesBid && !(bid > 0)) throw new Error(`bid must be greater than 0 for ${bidStrategy === "TARGET_COST" ? "a target-cost" : "a max-bid"} squad`);
  if (carriesBid) checkBid(policy, { value: bid, what: bidStrategy === "TARGET_COST" ? "target cost" : "bid" });
  if (bidStrategy === "AUTO_BID" && bid != null) throw new Error("bid is not used with AUTO_BID; leave it out");
  checkStrategyGoal(bidStrategy, optimizationGoal);
  if (!AD_SQUAD_GOALS.includes(optimizationGoal)) throw new Error(`goal must be one of ${AD_SQUAD_GOALS.join(", ")}`);
  const adType = childAdType ?? defaultAdType(optimizationGoal);
  if (!SQUAD_AD_TYPES.includes(adType)) throw new Error(`ad_type must be one of ${SQUAD_AD_TYPES.join(", ")}`);
  if (!GOAL_AD_TYPES[optimizationGoal]?.includes(adType)) throw new Error(`The goal ${optimizationGoal} cannot be used with ${adType} ads. Snap allows it for: ${GOAL_AD_TYPES[optimizationGoal].join(", ")}.`);
  const needsPixel = optimizationGoal.startsWith("PIXEL_");
  const isReengage = REENGAGE_GOALS.includes(optimizationGoal);
  const isAppEventGoal = isReengage || ["APP_PURCHASE", "APP_SIGNUP", "APP_ADD_TO_CART"].includes(optimizationGoal);
  // Snap lists only the 28-day window for sign-up and add-to-cart, so none is sent and Snap picks its own.
  const sendsWindow = needsPixel || isReengage || optimizationGoal === "APP_PURCHASE";
  if (needsPixel && !pixelId) throw new Error(`pixel_id is required for the goal ${optimizationGoal} (or set SNAP_PIXEL_ID)`);
  if (snapAppId != null && !UUID.test(snapAppId)) throw new Error("snap_app_id must be the Snap App ID (a UUID like 85a0bfd4-2f0c-4797-bceb-b0a8375c5828), from Ads Manager, Business Details, Snap App ID");
  if (isReengage && !snapAppId) throw new Error(`snap_app_id is required for the goal ${optimizationGoal}: it says which app the people already have`);
  if (appInstallState && !isReengage) throw new Error("app_install_state is only used with the goals APP_REENGAGE_OPEN and APP_REENGAGE_PURCHASE");
  if (appInstallState && !["INSTALLED", "NOT_INSTALLED", "ALL"].includes(appInstallState)) throw new Error("app_install_state must be INSTALLED, NOT_INSTALLED or ALL");
  if (productSetId && !needsPixel && !(isAppEventGoal && snapAppId)) throw new Error("A catalog ad squad needs a pixel goal such as PIXEL_PURCHASE, or an app goal (APP_PURCHASE, APP_REENGAGE_PURCHASE, APP_REENGAGE_OPEN) with snap_app_id");
  if (productSetId && !pixelId && !snapAppId) throw new Error("A catalog ad squad needs a pixel_id or a snap_app_id to track events");
  if (!["SWIPE_7DAY", "SWIPE_28DAY_VIEW_1DAY"].includes(conversionWindow)) throw new Error("conversion_window must be SWIPE_7DAY or SWIPE_28DAY_VIEW_1DAY");
  const targeting = buildTargeting({ countries, minAge, maxAge, gender, interests, osType, excludeSegmentIds, includeSegmentIds, productSetId, dpaMode, audienceDays, circles, appInstallState: isReengage ? appInstallState ?? "INSTALLED" : undefined, snapAppId });
  const squad = {
    campaign_id: campaignId,
    name: n,
    status: "PAUSED",
    type: "SNAP_ADS",
    child_ad_type: adType,
    targeting,
    placement_v2: { config: "AUTOMATIC" },
    billing_event: "IMPRESSION",
    optimization_goal: optimizationGoal,
    ...(pixelId ? { pixel_id: pixelId } : {}),
    ...(snapAppId ? { event_sources: { MOBILE_APP: [snapAppId] } } : {}),
    ...(productSetId ? { product_properties: { product_set_id: productSetId } } : {}),
    ...(sendsWindow ? { conversion_window: conversionWindow } : {}),
    bid_strategy: bidStrategy,
    start_time: now,
    ...(smart ? {} : lifetimeBudget != null ? { delivery_constraint: "LIFETIME_BUDGET", lifetime_budget_micro: Math.round(lifetimeBudget * 1_000_000), end_time: new Date(endTime).toISOString() } : { delivery_constraint: "DAILY_BUDGET", daily_budget_micro: Math.round(dailyBudget * 1_000_000) }),
  };
  if (carriesBid) squad.bid_micro = Math.round(bid * 1_000_000);
  return squad;
}

export async function createAdSquad({ client, adsquad, logFile }) {
  const created = await client.createEntity("adsquad", adsquad);
  logChange({ entity: "adsquad_create", id: created.id, change: `created PAUSED ad squad "${adsquad.name}"` }, logFile);
  return created;
}
