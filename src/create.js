// Creating a campaign from scratch and uploading media files. Everything is created PAUSED / unattached.
import { openSync, closeSync, readSync, readFileSync, statSync } from "node:fs";
import { checkStrategyGoal } from "./bid-strategy.js";
import { basename, extname } from "node:path";
import { logChange } from "./changes.js";
import { checkBid, checkDailyBudget, loadPolicy } from "./policy.js";
import { productAudiences } from "./catalog-ads.js";

const OBJECTIVES = ["SALES", "TRAFFIC", "AWARENESS", "ENGAGEMENT", "LEADS", "APP_PROMOTION"];
const startIn = (minutes) => new Date(Date.now() + minutes * 60_000).toISOString();

export function buildCampaign({ adAccountId, name, objective = "SALES", catalogId, now = startIn(10) }) {
  const n = String(name ?? "").trim();
  if (n.length < 3) throw new Error("name must be at least 3 characters");
  if (!OBJECTIVES.includes(objective)) throw new Error(`objective must be one of ${OBJECTIVES.join(", ")}`);
  if (catalogId && objective !== "SALES") throw new Error("A catalog (Dynamic Product Ads) campaign must have the SALES objective");
  if (catalogId && !/^[A-Za-z0-9_-]{1,64}$/.test(catalogId)) throw new Error("catalog_id must be an id");
  return {
    ad_account_id: adAccountId,
    name: n,
    status: "PAUSED",
    start_time: now,
    buy_model: "AUCTION",
    objective_v2_properties: { objective_v2_type: objective },
    ...(catalogId ? { product_properties: { catalog_id: catalogId } } : {}),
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
export function buildTargeting({ countries, minAge, maxAge, gender, interests, osType, excludeSegmentIds, includeSegmentIds, productSetId, dpaMode, audienceDays, circles }) {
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
  const segments = [];
  if (includeSegmentIds?.length) segments.push({ segment_id: includeSegmentIds, operation: "INCLUDE" });
  if (excludeSegmentIds?.length) segments.push({ segment_id: excludeSegmentIds, operation: "EXCLUDE" });
  if (segments.length) targeting.segments = segments;
  return targeting;
}

// Goals this builder supports, all for web (link) ads: sales-type goals need a pixel; reach, traffic and video-view goals do not.
export const AD_SQUAD_GOALS = ["PIXEL_PURCHASE", "PIXEL_ADD_TO_CART", "PIXEL_PAGE_VIEW", "PIXEL_SIGNUP", "SWIPES", "IMPRESSIONS", "VIDEO_VIEWS", "VIDEO_VIEWS_15_SEC", "LANDING_PAGE_VIEW", "STORY_OPENS", "LEAD_FORM_SUBMISSIONS", "APP_INSTALLS"];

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
};
// The ad type a squad gets when none is asked for: the one its goal implies, else a web link ad (what this builder always made before).
const DEFAULT_AD_TYPE = { LEAD_FORM_SUBMISSIONS: "LEAD_GENERATION", APP_INSTALLS: "APP_INSTALL", STORY_OPENS: "STORY" };
export const defaultAdType = (goal) => DEFAULT_AD_TYPE[goal] ?? "REMOTE_WEBPAGE";

// A new ad squad from a few choices. Always PAUSED. Defaults suit web purchase squads.
export function buildAdSquad({ campaignId, name, dailyBudget, bid, bidStrategy = "LOWEST_COST_WITH_MAX_BID", pixelId, countries, minAge, maxAge, gender, interests, osType, excludeSegmentIds, includeSegmentIds, conversionWindow = "SWIPE_7DAY", optimizationGoal = "PIXEL_PURCHASE", childAdType, circles, productSetId, dpaMode, audienceDays, now = startIn(10), env = process.env }) {
  const policy = loadPolicy(env);
  const n = String(name ?? "").trim();
  if (n.length < 3) throw new Error("name must be at least 3 characters");
  if (!(dailyBudget >= policy.minDailyBudget)) throw new Error(`daily_budget must be at least ${policy.minDailyBudget} (account currency)`);
  checkDailyBudget(policy, { value: dailyBudget, what: "daily_budget" });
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
  if (needsPixel && !pixelId) throw new Error(`pixel_id is required for the goal ${optimizationGoal} (or set SNAP_PIXEL_ID)`);
  if (productSetId && !needsPixel) throw new Error("A catalog ad squad needs a pixel goal such as PIXEL_PURCHASE");
  if (!["SWIPE_7DAY", "SWIPE_28DAY_VIEW_1DAY"].includes(conversionWindow)) throw new Error("conversion_window must be SWIPE_7DAY or SWIPE_28DAY_VIEW_1DAY");
  const targeting = buildTargeting({ countries, minAge, maxAge, gender, interests, osType, excludeSegmentIds, includeSegmentIds, productSetId, dpaMode, audienceDays, circles });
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
    ...(productSetId ? { product_properties: { product_set_id: productSetId } } : {}),
    ...(needsPixel ? { conversion_window: conversionWindow } : {}),
    bid_strategy: bidStrategy,
    delivery_constraint: "DAILY_BUDGET",
    daily_budget_micro: Math.round(dailyBudget * 1_000_000),
    start_time: now,
  };
  if (carriesBid) squad.bid_micro = Math.round(bid * 1_000_000);
  return squad;
}

export async function createAdSquad({ client, adsquad, logFile }) {
  const created = await client.createEntity("adsquad", adsquad);
  logChange({ entity: "adsquad_create", id: created.id, change: `created PAUSED ad squad "${adsquad.name}"` }, logFile);
  return created;
}
