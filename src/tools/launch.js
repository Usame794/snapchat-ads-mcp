// Launching: copy ad squad, create campaign and ad squad, upload media, targeting, schedule, lookalike audiences.
// Registered from registerTools() in ../tools.js, in the same order the tools had before the split.
import { planSchedule, planTargeting } from "../changes.js";
import { executeCopySquad, planCopySquad } from "../copy.js";
import { AD_SQUAD_GOALS, SQUAD_AD_TYPES, buildAdSquad, buildCampaign, isSmartBudget, createAdSquad, createCampaign, inspectMediaFile, uploadMedia } from "../create.js";
import { assertFileAllowed } from "../media-dir.js";
import { describeMediaUrl, uploadMediaFromUrl } from "../media-url.js";
import { buildLookalike, listProductSets } from "../readers.js";
import { z } from "zod";
import { id } from "./shared.js";

export function registerLaunch(ctx) {
  const { account, assertPixel, assertSegments, cfg, change, client, defaultCountries, fileState, logFile, ownCatalog, policy, write } = ctx;

  write(
    "snap_copy_adsquad",
    {
      description: "Copy one ad squad (optionally with its ads) into a target campaign. Created PAUSED. Budgets are scaled by budget_scale and must stay within the configured limits. Previews unless confirm=true.",
      shape: { adsquad_id: id(), target_campaign_id: id(), new_name: z.string().optional(), include_ads: z.boolean().default(false), budget_scale: z.number().positive().max(2).default(1) },
      repeatGuard: true,
    },
    async ({ adsquad_id, target_campaign_id, new_name, include_ads, budget_scale }) => {
      const squad = await client.getEntity("adsquad", adsquad_id, { return_placement_v2: true });
      const target = await client.getEntity("campaign", target_campaign_id);
      const ads = include_ads ? await client.listChildren("adsquad", adsquad_id, "ad") : [];
      const plan = planCopySquad({ squad, ads, newName: new_name, budgetScale: budget_scale, env: policy });
      return {
        targets: [{ entity: "adsquad", obj: squad }, { entity: "campaign", obj: target }],
        state: { squad, target, ads },
        preview: { applied: false, dry_run: true, would_create_in_campaign: target.name, would_create: plan.summary, note: "Nothing created. Re-run with confirm=true (PAUSED)." },
        execute: async () => {
          const created = await executeCopySquad({ client, plan, targetCampaignId: target_campaign_id, sourceSquadId: adsquad_id, logFile });
          return { applied: true, adsquad_id: created.adsquad.id, ads_created: created.ads, status: "PAUSED" };
        },
      };
    },
  );

  write(
    "snap_create_campaign",
    {
      description: "Create a new, empty campaign (always PAUSED, starting shortly after you enable it). Add ad squads with snap_create_adsquad or snap_copy_adsquad. Give catalog_id (objective SALES) for a catalog (Dynamic Product Ads) campaign. Give daily_budget for a campaign budget that Snap shares across the ad squads (Snap's Smart Budgets; not for catalog campaigns). Previews unless confirm=true.",
      shape: {
        name: z.string().min(3),
        objective: z.enum(["SALES", "TRAFFIC", "AWARENESS", "ENGAGEMENT", "LEADS", "APP_PROMOTION"]).default("SALES"),
        catalog_id: id().optional().describe("Makes it a catalog campaign; the catalog must belong to the ad account's organization"),
        daily_budget: z.number().positive().optional().describe("Campaign budget a day (account currency, at least 20): Snap spreads it over the ad squads. Then give goal too; the ad squads take no budget of their own. Not for catalog campaigns."),
        goal: z.enum(AD_SQUAD_GOALS).optional().describe("With daily_budget: the goal every ad squad in the campaign optimizes for"),
        bid_strategy: z.enum(["LOWEST_COST_WITH_MAX_BID", "TARGET_COST", "AUTO_BID"]).optional().describe("With daily_budget: the bid strategy for every ad squad. Default LOWEST_COST_WITH_MAX_BID, with a max bid on each squad."),
        target_cost: z.number().positive().optional().describe("With daily_budget and TARGET_COST: the cost per result to aim for"),
        pixel_id: id().optional().describe("With daily_budget and a PIXEL_* goal (defaults to SNAP_PIXEL_ID)"),
        conversion_window: z.enum(["SWIPE_7DAY", "SWIPE_28DAY_VIEW_1DAY"]).optional().describe("With daily_budget and a conversion goal"),
        promotion_type: z.enum(["APP_INSTALL", "APP_REENGAGEMENT"]).optional().describe("App campaigns (objective APP_PROMOTION): what the app campaign is for, as Snap Ads Manager shows it"),
        ios_app_id: z.string().optional().describe("App campaigns: the App Store id (digits), so Snap tracks installs and in-app events"),
        android_app_url: z.string().optional().describe("App campaigns: the Google Play package name, e.g. com.spotify.music"),
      },
      repeatGuard: true,
    },
    async ({ name, objective, catalog_id, daily_budget, goal, bid_strategy, target_cost, pixel_id, conversion_window, promotion_type, ios_app_id, android_app_url }) => {
      const adAccountId = account();
      if ((goal || bid_strategy || target_cost || conversion_window) && daily_budget == null) throw new Error("goal, bid_strategy, target_cost and conversion_window only apply with daily_budget (a campaign budget)");
      const smartBudget = daily_budget != null ? { dailyBudget: daily_budget, goal, bidStrategy: bid_strategy, targetCost: target_cost, pixelId: pixel_id ?? cfg.pixel, conversionWindow: conversion_window } : undefined;
      if (smartBudget?.pixelId) await assertPixel(smartBudget.pixelId);
      const build = () => buildCampaign({ adAccountId, name, objective, catalogId: catalog_id, smartBudget, promotionType: promotion_type, measurementSpec: { iosAppId: ios_app_id, androidAppUrl: android_app_url }, env: policy });
      build();
      const catalog = catalog_id ? await ownCatalog(catalog_id) : null;
      return {
        ...(catalog ? { targetIds: [catalog_id], state: { catalog: catalog.id } } : {}),
        preview: { applied: false, dry_run: true, would_create: { name: name.trim(), objective, status: "PAUSED", ...(catalog ? { catalog: catalog.name } : {}), ...(ios_app_id || android_app_url ? { tracked_apps: { ios_app_id, android_app_url } } : {}), ...(smartBudget ? { campaign_budget: { daily_budget, goal, bid_strategy: bid_strategy ?? "LOWEST_COST_WITH_MAX_BID", ...(target_cost ? { target_cost } : {}), note: "Snap shares this budget across the ad squads; each ad squad takes this goal and bid strategy and has no budget of its own." } } : {}) }, note: "Nothing created. Re-run with confirm=true." },
        execute: async () => ({ applied: true, campaign_id: (await createCampaign({ client, campaign: build(), logFile })).id, status: "PAUSED" }),
      };
    },
  );

  write(
    "snap_upload_media_from_url",
    {
      description: "Upload a picture (JPEG or PNG) or a video (MP4 or MOV) from a public https link to the ad account, up to 32 MB. For the hosted version, which cannot read files from your computer. It is not attached to any ad. Then poll snap_get_media until READY and use its id in a creative.",
      shape: { url: z.string().min(12).max(2000).describe("A public https link straight to the file"), name: z.string().min(1).max(100).optional() },
      repeatGuard: true,
    },
    async ({ url, name }) => {
      const where = describeMediaUrl(url);
      const adAccountId = account();
      return {
        state: { url },
        preview: { applied: false, dry_run: true, from: where.host, file: where.file, note: "Nothing downloaded or uploaded yet. Re-run with confirm=true; the link is checked (https, public address, JPEG/PNG/MP4/MOV, at most 32 MB) before anything is sent to Snapchat." },
        execute: async () => ({ applied: true, ...(await uploadMediaFromUrl({ client, adAccountId, url, name, logFile })) }),
      };
    },
  );

  write(
    "snap_upload_media",
    {
      description: "Upload a local video (.mp4/.mov) or image (.jpg/.png), up to 1 GB (files over 32 MB go in chunks), to the ad account. It is not attached to any ad. Then poll snap_get_media until READY and use snap_create_creative. Previews (file check only) unless confirm=true.",
      shape: { file_path: z.string().describe("Absolute path on this machine"), name: z.string().optional() },
      repeatGuard: true,
    },
    async ({ file_path, name }) => {
      assertFileAllowed(file_path, policy.mediaDir);
      const info = inspectMediaFile(file_path);
      const adAccountId = account();
      return {
        state: fileState(file_path),
        preview: { applied: false, dry_run: true, file: info.fileName, type: info.type, megabytes: Math.round((info.size / 1048576) * 10) / 10, note: "Nothing uploaded. Re-run with confirm=true." },
        execute: async () => ({ applied: true, ...(await uploadMedia({ client, adAccountId, filePath: file_path, name, logFile })) }),
      };
    },
  );

  write(
    "snap_create_adsquad",
    {
      description: "Create a new ad squad from a few choices (a web squad with a max bid, optimized for purchases by default; goal can be another pixel goal, traffic, awareness or video views). Always PAUSED. daily_budget and bid must be within the configured limits (SNAP_MIN_DAILY_BUDGET, SNAP_MAX_DAILY_BUDGET, SNAP_MAX_BID). Previews unless confirm=true. Pixel defaults to SNAP_PIXEL_ID.",
      shape: {
        campaign_id: id(),
        name: z.string().min(3),
        daily_budget: z.number().positive().optional().describe("In account currency, e.g. 25. Required, except in a campaign that has its own budget (snap_create_campaign with daily_budget), where it must be left out."),
        bid: z.number().positive().optional().describe("Max bid, or the target cost, in account currency (required unless bid_strategy is AUTO_BID)"),
        bid_strategy: z.enum(["LOWEST_COST_WITH_MAX_BID", "TARGET_COST", "AUTO_BID"]).default("LOWEST_COST_WITH_MAX_BID").describe("LOWEST_COST_WITH_MAX_BID: Snap bids at or below your bid. TARGET_COST: Snap aims for your average cost per result (the bid is the target). AUTO_BID: no bid, Snap decides. Snap allows target cost and auto-bid only for some goals."),
        pixel_id: id().optional(),
        interests: z.array(z.string()).optional().describe("Interest ids like SLC_11 (see snap_targeting_options)"),
        os_type: z.enum(["iOS", "ANDROID"]).optional(),
        exclude_segment_ids: z.array(id()).optional().describe("e.g. past-buyer audiences"),
        include_segment_ids: z.array(id()).optional(),
        countries: z.array(z.string()).optional().describe("2-letter codes, e.g. [\"us\"]; defaults to SNAP_DEFAULT_COUNTRY"),
        min_age: z.number().int().min(13).max(50).optional(),
        max_age: z.number().int().min(13).max(50).optional(),
        gender: z.enum(["MALE", "FEMALE", "OTHER"]).optional(),
        conversion_window: z.enum(["SWIPE_7DAY", "SWIPE_28DAY_VIEW_1DAY"]).default("SWIPE_7DAY"),
        goal: z.enum(AD_SQUAD_GOALS).default("PIXEL_PURCHASE").describe("What to optimize for. PIXEL_* goals (purchase, add to cart, page view, sign-up) need a pixel; SWIPES (traffic), IMPRESSIONS (awareness), VIDEO_VIEWS, STORY_OPENS and LANDING_PAGE_VIEW do not. LEAD_FORM_SUBMISSIONS is for lead generation ads and APP_INSTALLS for app install ads. APP_PURCHASE, APP_REENGAGE_OPEN and APP_REENGAGE_PURCHASE are app goals and take snap_app_id. In a campaign with its own budget the campaign's goal is used."),
        ad_type: z.enum(SQUAD_AD_TYPES).optional().describe("The kind of ads this squad will hold; usually left out. Options: REMOTE_WEBPAGE (link ads), SNAP_AD, STORY, COLLECTION, APP_INSTALL, DEEP_LINK or LEAD_GENERATION. Defaults to the one the goal implies (LEAD_GENERATION, APP_INSTALL, STORY for STORY_OPENS) and otherwise REMOTE_WEBPAGE. A Story, Collection, App Install, Deep Link or Lead ad only fits a squad made for its type."),
        circles: z.array(z.object({ latitude: z.number().min(-90).max(90), longitude: z.number().min(-180).max(180), radius: z.number().positive().describe("96 to 100,000 meters"), unit: z.enum(["METERS", "KILOMETERS", "FEET", "MILES"]).optional() }).strict()).max(500).optional().describe("Target people around places: circles of latitude, longitude and radius, inside the countries."),
        product_set_id: id().optional().describe("Catalog ads: the product set this ad squad shows. The campaign must be a catalog campaign (snap_create_campaign with catalog_id) whose catalog holds this set."),
        dpa_mode: z.enum(["retargeting", "prospecting"]).optional().describe("Catalog ads: retargeting (viewed or added to cart, did not buy) or prospecting (new people). Retargeting = people who viewed or added to cart but did not buy; prospecting = people who have not interacted with these products. Needs product_set_id."),
        audience_days: z.number().int().min(1).max(30).default(14).describe("Catalog ads: how many days of product activity count"),
        lifetime_budget: z.number().positive().optional().describe("Instead of daily_budget: the total to spend until end_time (account currency)"),
        end_time: z.string().optional().describe("With lifetime_budget: when the ad squad stops, ISO date and time with offset"),
        snap_app_id: z.string().optional().describe("The Snap App ID, a UUID from Ads Manager, Business Details. Needed for app goals and for catalog ads that track app events."),
        app_install_state: z.enum(["INSTALLED", "NOT_INSTALLED", "ALL"]).optional().describe("Re-engagement goals: who to reach, by whether they have the app (default INSTALLED)"),
      },
      repeatGuard: true,
    },
    async (a) => {
      await assertPixel(a.pixel_id);
      await assertSegments([...(a.include_segment_ids ?? []), ...(a.exclude_segment_ids ?? [])]);
      const campaign = await client.getEntity("campaign", a.campaign_id);
      const smartBudgetCampaign = isSmartBudget(campaign) ? campaign : undefined;
      if (a.product_set_id) {
        const catalogId = campaign.product_properties?.catalog_id;
        if (!catalogId) throw new Error("This campaign is not a catalog campaign. Create one with snap_create_campaign and catalog_id.");
        await ownCatalog(catalogId);
        if (!(await listProductSets(client, catalogId)).some((s) => s.id === a.product_set_id)) throw new Error(`Product set ${a.product_set_id} is not in this campaign's catalog.`);
        if (a.dpa_mode === "retargeting" && !(a.pixel_id ?? cfg.pixel)) throw new Error("Retargeting needs a pixel: give pixel_id or set SNAP_PIXEL_ID.");
      }
      const build = () => buildAdSquad({ campaignId: a.campaign_id, name: a.name, dailyBudget: a.daily_budget, bid: a.bid, bidStrategy: a.bid_strategy, pixelId: a.pixel_id ?? cfg.pixel, countries: a.countries ?? defaultCountries(), minAge: a.min_age, maxAge: a.max_age, gender: a.gender, interests: a.interests, osType: a.os_type, excludeSegmentIds: a.exclude_segment_ids, includeSegmentIds: a.include_segment_ids, conversionWindow: a.conversion_window, optimizationGoal: a.goal, childAdType: a.ad_type, circles: a.circles, productSetId: a.product_set_id, dpaMode: a.dpa_mode, audienceDays: a.audience_days, snapAppId: a.snap_app_id, appInstallState: a.app_install_state, smartBudgetCampaign, lifetimeBudget: a.lifetime_budget, endTime: a.end_time, env: policy });
      const adsquad = build();
      // Best-effort: ask Snap whether this app can use this goal. Never blocks; Snap's own answer is shown as it is.
      let appCheck;
      if (a.snap_app_id && /^APP_/.test(adsquad.optimization_goal)) {
        try {
          appCheck = await client.request("GET", `/mobile_apps/${a.snap_app_id}/campaign_eligibilities`, { query: { optimization_goal: adsquad.optimization_goal, ...(account() ? { ad_account_id: account() } : {}) } });
        } catch (e) {
          appCheck = { could_not_check: String(e.message).slice(0, 160) };
        }
      }
      const summary = { name: adsquad.name, in_campaign: campaign.name, ...(smartBudgetCampaign ? { budget: `from the campaign (${(campaign.daily_budget_micro ?? 0) / 1e6} a day, shared by its ad squads)` } : a.lifetime_budget != null ? { lifetime_budget: a.lifetime_budget, ends: adsquad.end_time } : { daily_budget: a.daily_budget }), bid_strategy: adsquad.bid_strategy, max_bid: a.bid, countries: a.countries ?? defaultCountries(), excluded_segments: a.exclude_segment_ids?.length ?? 0, interests: a.interests?.length ?? 0, os_type: a.os_type, ...(a.circles?.length ? { around_places: a.circles.map((c) => `${c.radius} ${(c.unit ?? "METERS").toLowerCase()} around ${c.latitude}, ${c.longitude}`) } : {}), goal: adsquad.optimization_goal, conversion_window: adsquad.conversion_window, ...(a.snap_app_id ? { app: { snap_app_id: a.snap_app_id, ...(appCheck ? { snap_says: appCheck } : {}), ...(adsquad.targeting.app_install_states ? { people: adsquad.targeting.app_install_states[0].state } : {}) } } : {}), ...(a.product_set_id ? { catalog_ads: { product_set_id: a.product_set_id, mode: a.dpa_mode, product_activity_days: a.audience_days } } : {}), status: "PAUSED" };
      return {
        targets: [{ entity: "campaign", obj: campaign }],
        state: { campaign },
        preview: { applied: false, dry_run: true, would_create: summary, note: "Nothing created. Re-run with confirm=true (PAUSED)." },
        execute: async () => ({ applied: true, adsquad_id: (await createAdSquad({ client, adsquad: build(), logFile })).id, status: "PAUSED" }),
      };
    },
  );

  write(
    "snap_set_targeting",
    {
      description: "Change an ad squad's targeting: countries, age, gender, interests, device OS, include segments, or stop excluding segments. Everything not mentioned is kept; countries that stay in the list keep their regional geo entries. Previews unless confirm=true.",
      shape: {
        adsquad_id: id(),
        countries: z.array(z.string()).optional(),
        min_age: z.number().int().min(13).max(50).optional(),
        max_age: z.number().int().min(13).max(50).optional(),
        gender: z.enum(["MALE", "FEMALE", "OTHER"]).optional(),
        interests: z.array(z.string()).optional().describe("Replace interests with these ids (e.g. SLC_11); use snap_targeting_options to find ids"),
        clear_interests: z.boolean().optional(),
        os_type: z.enum(["iOS", "ANDROID"]).optional(),
        clear_devices: z.boolean().optional(),
        include_segments: z.array(id()).optional(),
        remove_exclusions: z.array(id()).optional().describe("Segment ids to stop excluding"),
      },
      destructive: true,
    },
    async ({ adsquad_id, countries, min_age, max_age, gender, interests, clear_interests, os_type, clear_devices, include_segments, remove_exclusions }) => {
      await assertSegments(include_segments);
      return change("adsquad", adsquad_id, (cur) => planTargeting(cur, { countries, minAge: min_age, maxAge: max_age, gender, interests, clearInterests: clear_interests, osType: os_type, clearDevices: clear_devices, includeSegments: include_segments, removeExclusions: remove_exclusions }));
    },
  );

  write(
    "snap_set_schedule",
    {
      description: "Set start_time and/or end_time (ISO with offset) on a campaign or ad squad. end_time must be in the future and after the start. A change that lets an ACTIVE item deliver sooner (an earlier start, or reviving an ended item) is checked and limited like enabling it. Previews unless confirm=true.",
      shape: { entity: z.enum(["campaign", "adsquad"]), id: id(), start_time: z.string().optional(), end_time: z.string().optional() },
      destructive: true,
    },
    ({ entity, id: entityId, start_time, end_time }) => change(entity, entityId, (cur) => planSchedule(cur, { startTime: start_time, endTime: end_time })),
  );

  write(
    "snap_create_lookalike",
    {
      description: "Create a lookalike audience from a first-party (customer list) seed segment. Creates an audience only, nothing is delivered. Previews unless confirm=true.",
      shape: { seed_segment_id: id(), name: z.string().min(3), countries: z.array(z.string()).optional().describe("2-letter codes; defaults to SNAP_DEFAULT_COUNTRY"), type: z.enum(["BALANCE", "SIMILARITY", "REACH"]).default("BALANCE"), retention_days: z.number().int().min(1).max(180).default(180) },
      repeatGuard: true,
    },
    async ({ seed_segment_id, name, countries, type, retention_days }) => {
      const seed = await client.getEntity("segment", seed_segment_id);
      const obj = buildLookalike({ adAccountId: account(), seedSegmentId: seed_segment_id, name, countries: countries ?? defaultCountries(), type, retentionDays: retention_days });
      return {
        targets: [{ entity: "segment", obj: seed }],
        state: { seed: { id: seed.id, name: seed.name, source_type: seed.source_type } },
        preview: { applied: false, dry_run: true, would_create: { name: obj.name, type, countries: obj.creation_spec.countries, seed: seed.name, seed_size: seed.approximate_number_users, seed_source: seed.source_type }, note: "Nothing created. Re-run with confirm=true." },
        execute: async () => {
          const created = await client.createEntity("segment", obj);
          return { applied: true, segment_id: created.id, name: created.name };
        },
      };
    },
  );
}
