// Looking things up: lists, single items, statistics, media, segments, pixels, catalogs, targeting.
// Registered from registerTools() in ../tools.js, in the same order the tools had before the split.
import { getMedia } from "../influencer.js";
import { listCatalogs, listPixels, listProductSets, listSegments, rawGet } from "../readers.js";
import { breakdownReport } from "../report.js";
import { z } from "zod";
import { ListResult, brief, id } from "./shared.js";

export function registerLookup(ctx) {
  const { account, attributionShape, client, entityEnum, read } = ctx;

  // Lists read every page, apply the status filter to ALL rows, and only then cut to `limit`. If anything was left out, say so.
  const nameFilter = z.string().min(1).max(100).optional().describe("Only items whose name contains this text (case-insensitive). Use it to find one item in a big account.");
  // Big accounts: Snap does not sort lists, and one call reads at most max_pages x 500 items (default 20 = 10,000). Two ways out: look an item up
  // by its id (snap_get_entity), or read deeper with max_pages (up to 100 = 50,000 items; each page is one request to Snapchat).
  const maxPages = z.number().int().min(1).max(100).default(20).describe("Pages of 500 to read (default 20 = 10,000 items). Raise it in a very big account when the list says it is incomplete.");
  const newestFirst = z.boolean().default(false).describe("Put the most recently created or changed items first (useful to find what was just made).");
  const byNewest = (a, b) => String(b.created_at ?? b.updated_at ?? "").localeCompare(String(a.created_at ?? a.updated_at ?? ""));
  const INCOMPLETE = (reason, what) => `The list is INCOMPLETE (${reason}); more ${what} exist that are not included. Nothing missing means nothing: to check one item, look it up by its id (snap_get_entity), or read deeper with max_pages (up to 100).`;
  const listRows = async (path, entity, { status, limit, offset = 0, format, nameContains, pages = 20, newest = false }) => {
    const { items, complete, reason } = await client.listPaged(path, entity, { maxPages: pages });
    const needle = nameContains?.toLowerCase();
    const matching = items.filter((x) => { const r = brief(x); return (!status || r.status === status) && (!needle || String(r.name ?? "").toLowerCase().includes(needle)); });
    if (newest) matching.sort(byNewest);
    const rows = matching.map(brief);
    const notes = [];
    if (!complete) notes.push(INCOMPLETE(reason, "items"));
    if (rows.length > limit && offset === 0) notes.push(`${rows.length} items match; showing the first ${limit}. Raise limit (max 500) or narrow the filters, or repeat with offset=${limit} for the next rows.`);
    return new ListResult(rows, notes, { limit, offset, incomplete: !complete, format });
  };
  const PAGING = {
    offset: z.number().int().min(0).default(0).describe("Skip this many rows (for the next page, use next_offset from the previous answer)."),
    response_format: z.enum(["concise", "detailed"]).default("detailed").describe("concise = only id, name and status; detailed = every field."),
  };

  read(
    "snap_list_campaigns",
    {
      description: "List campaigns in an ad account (read-only). Uses SNAP_AD_ACCOUNT_ID if no account is given. Reads every page and applies the status and name_contains filters before the limit (use name_contains to find one campaign in a big account); a note says when the list is cut.",
      shape: { ad_account_id: id().optional(), status: z.enum(["ACTIVE", "PAUSED"]).optional(), name_contains: nameFilter, limit: z.number().int().min(1).max(500).default(100), max_pages: maxPages, newest_first: newestFirst, ...PAGING },
    },
    ({ ad_account_id, status, name_contains, limit, offset, response_format, max_pages, newest_first }) => listRows(`/adaccounts/${account(ad_account_id)}/campaigns`, "campaign", { status, limit, offset, format: response_format, nameContains: name_contains, pages: max_pages, newest: newest_first }),
  );

  read(
    "snap_list_adsquads",
    {
      description: "List ad squads for a campaign, or for the whole ad account when only the account is given (read-only). Reads every page and applies the status filter before the limit; a note says when the list is cut.",
      shape: { campaign_id: id().optional(), ad_account_id: id().optional(), status: z.enum(["ACTIVE", "PAUSED"]).optional(), name_contains: nameFilter, limit: z.number().int().min(1).max(500).default(100), max_pages: maxPages, newest_first: newestFirst, ...PAGING },
    },
    ({ campaign_id, ad_account_id, status, name_contains, limit, offset, response_format, max_pages, newest_first }) => listRows(campaign_id ? `/campaigns/${campaign_id}/adsquads` : `/adaccounts/${account(ad_account_id)}/adsquads`, "adsquad", { status, limit, offset, format: response_format, nameContains: name_contains, pages: max_pages, newest: newest_first }),
  );

  read("snap_list_ads", { description: "List ads in an ad squad (read-only). Reads every page; a note says when the list is cut.", shape: { adsquad_id: id(), limit: z.number().int().min(1).max(500).default(500), ...PAGING } }, ({ adsquad_id, limit, offset, response_format }) => listRows(`/adsquads/${adsquad_id}/ads`, "ad", { limit, offset, format: response_format }));

  read("snap_get_entity", { description: "Get one campaign, ad squad, ad or creative in full by its id, including targeting (read-only). The sure way to check an item you just made in a very big account, where name search can miss it.", shape: { entity: z.enum(["campaign", "adsquad", "ad", "creative"]), id: id() } }, ({ entity, id: entityId }) => client.getEntity(entity, entityId));

  read(
    "snap_get_stats",
    {
      description: "Stats for one campaign, ad squad or ad over a window (read-only). Times must fall on the hour; spend is in micro-currency.",
      shape: {
        entity: entityEnum,
        id: id(),
        start_time: z.string().describe("ISO date-time on the hour, with offset, e.g. 2026-10-19T00:00:00+00:00"),
        end_time: z.string(),
        granularity: z.enum(["TOTAL", "DAY", "HOUR"]).default("TOTAL"),
        fields: z.array(z.string()).default(["impressions", "spend", "swipes", "conversion_purchases", "conversion_purchases_value", "frequency"]),
      },
    },
    async ({ entity, id: entityId, start_time, end_time, granularity, fields }) => {
      const base = { campaign: "campaigns", adsquad: "adsquads", ad: "ads" }[entity];
      return client.request("GET", `/${base}/${entityId}/stats`, { query: { granularity, start_time, end_time, fields: fields.join(",") } });
    },
  );

  read(
    "snap_list_creatives",
    {
      description: "List creatives in an ad account (read-only), so you can see what can be reused. Reads every page; a note says when the list is cut.",
      shape: { ad_account_id: id().optional(), name_contains: nameFilter, limit: z.number().int().min(1).max(500).default(50), max_pages: maxPages, newest_first: newestFirst, ...PAGING },
    },
    async ({ ad_account_id, name_contains, limit, offset, response_format, max_pages, newest_first }) => {
      const { items, complete, reason } = await client.listPaged(`/adaccounts/${account(ad_account_id)}/creatives`, "creative", { maxPages: max_pages });
      const needle = name_contains?.toLowerCase();
      const kept = items.filter((c) => !needle || String(c.name ?? "").toLowerCase().includes(needle));
      if (newest_first) kept.sort(byNewest);
      const rows = kept.map((c) => ({ id: c.id, name: c.name, type: c.type, render_type: c.render_type, status: c.status, updated_at: c.updated_at }));
      const notes = [];
      if (!complete) notes.push(INCOMPLETE(reason, "creatives"));
      if (rows.length > limit && offset === 0) notes.push(`${rows.length} creatives found; showing the first ${limit}. Raise limit (max 500), or repeat with offset=${limit} for the next rows.`);
      return new ListResult(rows, notes, { limit, offset, incomplete: !complete, format: response_format });
    },
  );

  read(
    "snap_list_media",
    {
      description: "List the images and videos in the ad account (read-only), newest first, to find a media_id for snap_create_creative, snap_create_story_creative or snap_create_collection_creative. By default only READY media; filter by type and name. Reads every page; a note says when the list is cut.",
      shape: {
        type: z.enum(["IMAGE", "VIDEO"]).optional(),
        ready_only: z.boolean().default(true),
        name_contains: z.string().min(1).max(100).optional(),
        limit: z.number().int().min(1).max(500).default(50),
        ...PAGING,
        ad_account_id: id().optional(),
      },
    },
    async ({ type, ready_only, name_contains, limit, ad_account_id, offset, response_format }) => {
      const { items, complete, reason } = await client.listPaged(`/adaccounts/${account(ad_account_id)}/media`, "media");
      const needle = name_contains?.toLowerCase();
      const rows = items
        .filter((m) => (!type || m.type === type) && (!ready_only || m.media_status === "READY") && (!needle || String(m.name ?? "").toLowerCase().includes(needle)))
        .sort((a, b) => String(b.created_at ?? b.updated_at ?? "").localeCompare(String(a.created_at ?? a.updated_at ?? "")))
        .map((m) => ({ id: m.id, name: m.name, type: m.type, media_status: m.media_status, duration_in_seconds: m.duration_in_seconds, video_metadata: m.video_metadata, image_metadata: m.image_metadata, created_at: m.created_at }));
      const notes = [];
      if (!complete) notes.push(`The list is INCOMPLETE (${reason}); more media exist that are not included.`);
      if (rows.length > limit && offset === 0) notes.push(`${rows.length} media match; showing the newest ${limit}. Raise limit (max 500) or narrow the filters, or repeat with offset=${limit} for the next rows.`);
      return new ListResult(rows, notes, { limit, offset, incomplete: !complete, format: response_format });
    },
  );

  read("snap_get_media", { description: "Get a media asset and its processing status (read-only). Use after claiming an ad code.", shape: { media_id: id() } }, async ({ media_id }) => {
    const m = await getMedia(client, media_id);
    return { id: m.id, type: m.type, media_status: m.media_status, duration_in_seconds: m.duration_in_seconds, content_source_type: m.content_source_type, video_metadata: m.video_metadata };
  });

  read(
    "snap_report",
    {
      description: "Performance table for a campaign or ad squad broken down by ad squad or ad: spend, purchases, ROAS, CPA, swipe rate and frequency (read-only). Times must fall on the hour, with offset.",
      shape: { entity: z.enum(["campaign", "adsquad"]), id: id(), breakdown: z.enum(["adsquad", "ad"]), start_time: z.string().describe("e.g. 2026-10-19T00:00:00+00:00"), end_time: z.string(), ...attributionShape },
    },
    (args) => breakdownReport(client, args),
  );

  read(
    "snap_api_get",
    {
      description: "Read-only GET against the Snap Marketing API for anything without a dedicated tool (allow-listed paths only, e.g. /adaccounts/{id}/..., /pixels/{id}/..., /organizations/{id}/...). Query values go in `query`. Never writes.",
      shape: { path: z.string().describe("Starts with /, no query string"), query: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).default({}), max_chars: z.number().int().min(1000).max(100000).default(20000) },
    },
    ({ path, query, max_chars }) => rawGet(client, { path, query, maxChars: max_chars }),
  );

  read(
    "snap_list_segments",
    {
      description: "List audience segments (customer lists, pixel, engagement, lookalike) with size and status, largest first (read-only).",
      shape: { source_type: z.enum(["FIRST_PARTY", "PIXEL", "ENGAGEMENT", "LOOKALIKE"]).optional(), min_size: z.number().int().min(0).default(0), limit: z.number().int().min(1).max(300).default(60), ad_account_id: id().optional(), ...PAGING },
    },
    async ({ source_type, min_size, limit, ad_account_id, offset, response_format }) => new ListResult(await listSegments(client, account(ad_account_id), { sourceType: source_type, minSize: min_size }), [], { limit, offset, format: response_format }),
  );

  read("snap_list_pixels", { description: "List the Snap pixels of the ad account (read-only).", shape: { ad_account_id: id().optional(), limit: z.number().int().min(1).max(500).default(100), ...PAGING } }, async ({ ad_account_id, limit, offset, response_format }) => new ListResult(await listPixels(client, account(ad_account_id)), [], { limit, offset, format: response_format }));

  read(
    "snap_list_catalogs",
    { description: "List product catalogs of the organization (read-only). Organization id defaults to the ad account's organization.", shape: { organization_id: id().optional(), limit: z.number().int().min(1).max(500).default(100), ...PAGING } },
    async ({ organization_id, limit, offset, response_format }) => {
      const org = organization_id ?? (await client.request("GET", `/adaccounts/${account()}`)).adaccounts[0].adaccount.organization_id;
      return new ListResult(await listCatalogs(client, org), [], { limit, offset, format: response_format });
    },
  );

  read("snap_list_product_sets", { description: "List product sets of a catalog (read-only).", shape: { catalog_id: id(), limit: z.number().int().min(1).max(500).default(100), ...PAGING } }, async ({ catalog_id, limit, offset, response_format }) => new ListResult(await listProductSets(client, catalog_id), [], { limit, offset, format: response_format }));
  return { PAGING };
}
