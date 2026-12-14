// Creatives and ads: web, snap, story, collection and influencer formats.
// Registered from registerTools() in ../tools.js, in the same order the tools had before the split.
import { buildDynamicCreative, creativeProductSet, squadProductSet } from "../catalog-ads.js";
import { STORY_PART_TYPES, WEB_VIEW_CTAS, adTypeFor, DYNAMIC_TILES_MAX, DYNAMIC_TILES_MIN, buildCollectionCreative, buildCompositeCreative, buildCreativeElement, buildDynamicCollectionCreative, buildDynamicCreativeElement, buildDynamicInteractionZone, buildInteractionZone, buildPreviewCreative, buildSnapAdCreative, checkProductImage, mediaSize } from "../formats.js";
import { buildAd, buildCreative, getMedia, runInfluencerFlow, validateAdCode } from "../influencer.js";
import { z } from "zod";
import { id } from "./shared.js";

export function registerCreativesAndAds(ctx) {
  const { account, brandProfile, client, logFile, ownProductSet, write } = ctx;

  write(
    "snap_create_creative",
    {
      description: "Create a creative from a READY image or video: WEB_VIEW (default; swipe-up opens a web page) or SNAP_AD (the Snap only, no link and no call to action). DYNAMIC_PRODUCT is a catalog ad creative: no media; it needs dynamic_template_id and product_set_id, and the product pages come from the catalog. Use the result in snap_create_ad, or as a part of a Story with snap_create_story_creative. Previews unless confirm=true.",
      shape: {
        media_id: id().optional().describe("Required except for DYNAMIC_PRODUCT"),
        name: z.string(),
        headline: z.string().describe("Max 34 characters"),
        creative_type: z.enum(["WEB_VIEW", "SNAP_AD", "DYNAMIC_PRODUCT"]).default("WEB_VIEW"),
        dynamic_template_id: id().optional().describe("DYNAMIC_PRODUCT only (see snap_list_dynamic_templates)"),
        product_set_id: id().optional().describe("DYNAMIC_PRODUCT only: must be the product set of the ad squad that will run this creative"),
        url_macro_parameters: z.string().max(500).optional().describe("DYNAMIC_PRODUCT only, e.g. utm_campaign=campaign.name&utm_content=ad.id"),
        url: z.string().optional().describe("https:// landing page (required for WEB_VIEW, not allowed for SNAP_AD)"),
        call_to_action: z.enum(WEB_VIEW_CTAS).default("SHOP_NOW").describe("WEB_VIEW only"),
        profile_id: id().optional(),
      },
      repeatGuard: true,
    },
    async ({ media_id, name, headline, creative_type, url, call_to_action, profile_id, dynamic_template_id, product_set_id, url_macro_parameters }) => {
      if (creative_type === "DYNAMIC_PRODUCT") {
        if (media_id || url) throw new Error("A DYNAMIC_PRODUCT creative has no media or url of its own: the products come from the catalog. Leave media_id and url out.");
        const obj = buildDynamicCreative({ adAccountId: account(), profileId: await brandProfile(profile_id), name, headline, callToAction: call_to_action, templateId: dynamic_template_id, productSetId: product_set_id, urlMacroParameters: url_macro_parameters });
        await ownProductSet(product_set_id);
        const template = await client.getEntity("dynamic_template", dynamic_template_id);
        if (!template.ad_account_id) throw new Error("Snap did not say which ad account that dynamic template belongs to, so it cannot be verified; refusing to use it.");
        if (template.ad_account_id !== account()) throw new Error("That dynamic template belongs to another ad account; refusing to use it.");
        return {
          targetIds: [dynamic_template_id, product_set_id],
          state: { template: template.id },
          preview: { applied: false, dry_run: true, would_create: { type: "WEB_VIEW (dynamic)", name: obj.name, headline: obj.headline, cta: obj.call_to_action, template: template.name, product_set_id, url_macro_parameters: obj.url_macro_parameters }, note: "Nothing created. The ad squad that runs it must use the same product_set_id. Re-run with confirm=true." },
          execute: async () => {
            const created = await client.createEntity("creative", obj);
            return { applied: true, creative_id: created.id, name: created.name };
          },
        };
      }
      if (!media_id) throw new Error("media_id is required (only DYNAMIC_PRODUCT creatives have none)");
      if (dynamic_template_id || product_set_id || url_macro_parameters) throw new Error("dynamic_template_id, product_set_id and url_macro_parameters belong to DYNAMIC_PRODUCT creatives");
      if (creative_type === "SNAP_AD" && url) throw new Error("A SNAP_AD creative has no link; leave url out or use creative_type WEB_VIEW");
      const obj = creative_type === "SNAP_AD"
        ? buildSnapAdCreative({ adAccountId: account(), profileId: await brandProfile(profile_id), mediaId: media_id, name, headline })
        : buildCreative({ adAccountId: account(), profileId: await brandProfile(profile_id), mediaId: media_id, name, headline, callToAction: call_to_action, url });
      const media = await getMedia(client, media_id);
      if (media.media_status !== "READY") throw new Error(`Media is ${media.media_status}, not READY yet`);
      return {
        targetIds: [media_id],
        state: { media_status: media.media_status },
        preview: { applied: false, dry_run: true, would_create: { type: obj.type, name: obj.name, headline: obj.headline, cta: obj.call_to_action, url: obj.web_view_properties?.url, media: media_id, media_type: media.type }, note: "Nothing created. Re-run with confirm=true." },
        execute: async () => {
          const created = await client.createEntity("creative", obj);
          return { applied: true, creative_id: created.id, name: created.name };
        },
      };
    },
  );

  write(
    "snap_create_ad",
    {
      description: "Create an ad from an existing creative inside an ad squad. The ad type follows the creative (WEB_VIEW -> REMOTE_WEBPAGE, SNAP_AD -> SNAP_AD, COMPOSITE Story -> STORY, COLLECTION -> COLLECTION); give ad_type only for other formats. Always created PAUSED. Previews unless confirm=true.",
      shape: { creative_id: id(), adsquad_id: id(), name: z.string(), ad_type: z.string().optional().describe("Normally left out: it is taken from the creative") },
      repeatGuard: true,
    },
    async ({ creative_id, adsquad_id, name, ad_type }) => {
      const squad = await client.getEntity("adsquad", adsquad_id);
      const creative = await client.getEntity("creative", creative_id);
      const obj = buildAd({ adSquadId: adsquad_id, creativeId: creative_id, name, type: adTypeFor(creative.type, ad_type) });
      if (creative.render_type === "DYNAMIC") {
        const squadSet = squadProductSet(squad);
        const creativeSet = creativeProductSet(creative);
        if (!squadSet) throw new Error("This creative is a catalog (dynamic) creative, but the ad squad has no product set. Create the ad squad with product_set_id.");
        if (squadSet !== creativeSet) throw new Error(`The creative uses product set ${creativeSet} but the ad squad uses ${squadSet}. Snap requires them to match.`);
        obj.render_type = "DYNAMIC";
      } else if (squadProductSet(squad)) {
        throw new Error("This ad squad is a catalog ad squad: it only takes catalog (DYNAMIC_PRODUCT) creatives.");
      }
      return {
        targets: [{ entity: "adsquad", obj: squad }, { entity: "creative", obj: creative }],
        state: { squad, creative },
        preview: { applied: false, dry_run: true, ...(squad.child_ad_type && squad.child_ad_type !== obj.type ? { type_warning: `This ad squad is made for ${squad.child_ad_type} ads and this is a ${obj.type} ad. Snap may refuse it. For a ${obj.type} ad, create the ad squad with snap_create_adsquad and ad_type ${obj.type}.` } : {}), would_create: { name: obj.name, in_adsquad: squad.name, squad_status: squad.status, creative: creative.name, creative_type: creative.type, type: obj.type, ...(obj.render_type ? { render_type: obj.render_type, product_set_id: squadProductSet(squad) } : {}), status: "PAUSED" }, note: "Nothing created. Re-run with confirm=true." },
        execute: async () => ({ applied: true, ad_id: (await client.createEntity("ad", obj)).id, status: "PAUSED" }),
      };
    },
  );

  write(
    "snap_create_story_creative",
    {
      description:
        "Create a Story Ad creative: 1-20 existing creatives (SNAP_AD, WEB_VIEW, APP_INSTALL or DEEP_LINK) shown in the given order, which cannot change later. With `preview` it also creates the tile shown in the Stories tab (a 3:5 PNG image, a headline of up to 55 characters, optional logo); without it the Story only runs between other stories. Creates creatives only, nothing delivers; use the returned creative with snap_create_ad (ad type STORY). Previews unless confirm=true.",
      shape: {
        name: z.string(),
        headline: z.string().describe("Max 34 characters"),
        creative_ids: z.array(id()).min(1).max(20).describe("The Snaps of the Story, in order"),
        preview: z.object({ preview_media_id: id().describe("Tile image: must be 3:5 portrait, such as 360x600 px (Snap refuses other shapes)"), preview_headline: z.string().describe("Max 55 characters"), logo_media_id: id().optional() }).strict().optional(),
        profile_id: id().optional(),
      },
      repeatGuard: true,
    },
    async ({ name, headline, creative_ids, preview, profile_id }) => {
      const adAccountId = account();
      const profileId = await brandProfile(profile_id);
      buildCompositeCreative({ adAccountId, profileId, name, headline, creativeIds: creative_ids });
      const parts = [];
      for (const cid of creative_ids) {
        const c = await client.getEntity("creative", cid);
        if (!STORY_PART_TYPES.includes(c.type)) throw new Error(`Creative "${c.name}" is ${c.type}; a Story can only contain ${STORY_PART_TYPES.join(", ")}`);
        parts.push(c);
      }
      const media = {};
      if (preview) {
        buildPreviewCreative({ adAccountId, name: `${name} - preview`, previewMediaId: preview.preview_media_id, previewHeadline: preview.preview_headline, logoMediaId: preview.logo_media_id });
        for (const mid of [preview.preview_media_id, preview.logo_media_id].filter(Boolean)) {
          const m = await getMedia(client, mid);
          if (m.media_status !== "READY") throw new Error(`Media ${mid} is ${m.media_status}, not READY yet`);
          media[mid] = m.media_status;
        }
      }
      return {
        targets: parts.map((obj) => ({ entity: "creative", obj })),
        state: { parts, media },
        preview: { applied: false, dry_run: true, would_create: { story: name, headline: headline.trim(), snaps_in_order: parts.map((p) => ({ id: p.id, name: p.name, type: p.type })), preview_tile: preview ? { headline: preview.preview_headline.trim(), logo: Boolean(preview.logo_media_id) } : "none (runs only between other stories)" }, note: "Nothing created. The order of the Snaps cannot be changed later. Re-run with confirm=true." },
        execute: async () => {
          const done = {};
          try {
            if (preview) {
              done.preview_creative_id = (await client.createEntity("creative", buildPreviewCreative({ adAccountId, name: `${name} - preview`, previewMediaId: preview.preview_media_id, previewHeadline: preview.preview_headline, logoMediaId: preview.logo_media_id }))).id;
            }
            done.story_creative_id = (await client.createEntity("creative", buildCompositeCreative({ adAccountId, profileId, name, headline, creativeIds: creative_ids, previewCreativeId: done.preview_creative_id }))).id;
          } catch (e) {
            throw new Error(`${e.message}. Created so far (creatives do not deliver by themselves): ${JSON.stringify(done)}`);
          }
          return { applied: true, ...done, next: "Use story_creative_id with snap_create_ad (ad type STORY); the ad is created PAUSED." };
        },
      };
    },
  );

  write(
    "snap_create_collection_creative",
    {
      description:
        "Create a Collection Ad creative: a main image or video plus 4-20 product tiles, each a square image (1:1, at least 120x120 px) that opens its own https page, and a fallback page for a swipe on the main Snap. Creates the product tiles, the row that holds them and the COLLECTION creative; nothing delivers. Use the returned creative with snap_create_ad (ad type COLLECTION). Previews unless confirm=true. For a catalog Collection ad, where Snap fills the tiles from a product set, use snap_create_dynamic_collection_creative instead.",
      shape: {
        name: z.string(),
        top_snap_media_id: id().describe("The main image or video (READY)"),
        headline: z.string().describe("Max 34 characters"),
        fallback_url: z.string().describe("https:// page opened by a swipe on the main Snap"),
        button_label: z.enum(WEB_VIEW_CTAS).default("SHOP_NOW").describe("Label of the product row"),
        products: z
          .array(z.object({ name: z.string(), image_media_id: id().describe("Product tile image (READY), at least 120x120 px"), url: z.string().describe("https:// product page"), title: z.string().optional(), description: z.string().optional() }).strict())
          .min(4)
          .max(20),
        profile_id: id().optional(),
      },
      repeatGuard: true,
    },
    async ({ name, top_snap_media_id, headline, fallback_url, button_label, products, profile_id }) => {
      const adAccountId = account();
      const profileId = await brandProfile(profile_id);
      const elements = products.map((p) => buildCreativeElement({ adAccountId, name: p.name, imageMediaId: p.image_media_id, url: p.url, title: p.title, description: p.description }));
      buildInteractionZone({ adAccountId, name: `${name} - products`, headline: button_label, creativeElementIds: products.map((_, i) => `placeholder-${i}`) });
      buildCollectionCreative({ adAccountId, profileId, name, topSnapMediaId: top_snap_media_id, headline, interactionZoneId: "placeholder", fallbackUrl: fallback_url });
      const media = {};
      const read = async (mid) => {
        if (!media[mid]) {
          const m = await getMedia(client, mid);
          if (m.media_status !== "READY") throw new Error(`Media ${mid} is ${m.media_status}, not READY yet`);
          media[mid] = m;
        }
        return media[mid];
      };
      const main = await read(top_snap_media_id);
      const warnings = [];
      for (const p of products) {
        const w = checkProductImage(await read(p.image_media_id), `Image of "${p.name}" (${p.image_media_id})`);
        if (w) warnings.push(w);
      }
      const sizeOf = (m) => {
        const s = mediaSize(m);
        return s ? `${s.width}x${s.height}` : "unknown";
      };
      return {
        targetIds: Object.keys(media),
        state: { media: Object.fromEntries(Object.entries(media).map(([k, m]) => [k, m.media_status])) },
        preview: {
          applied: false,
          dry_run: true,
          would_create: {
            collection: name,
            headline: headline.trim(),
            button_label,
            fallback_url,
            main_snap: { media_id: top_snap_media_id, type: main.type, size: sizeOf(main) },
            products: products.map((p) => ({ name: p.name, url: p.url, image_media_id: p.image_media_id, image_size: sizeOf(media[p.image_media_id]) })),
          },
          ...(warnings.length ? { warnings } : {}),
          note: "Nothing created. Re-run with confirm=true.",
        },
        execute: async () => {
          const done = { product_tile_ids: [] };
          try {
            for (const el of elements) done.product_tile_ids.push((await client.createEntity("creative_element", el)).id);
            done.interaction_zone_id = (await client.createEntity("interaction_zone", buildInteractionZone({ adAccountId, name: `${name} - products`, headline: button_label, creativeElementIds: done.product_tile_ids }))).id;
            done.collection_creative_id = (await client.createEntity("creative", buildCollectionCreative({ adAccountId, profileId, name, topSnapMediaId: top_snap_media_id, headline, interactionZoneId: done.interaction_zone_id, fallbackUrl: fallback_url }))).id;
          } catch (e) {
            throw new Error(`${e.message}. Created so far (none of it delivers by itself): ${JSON.stringify(done)}`);
          }
          return { applied: true, ...done, next: "Use collection_creative_id with snap_create_ad (ad type COLLECTION); the ad is created PAUSED." };
        },
      };
    },
  );

  write(
    "snap_create_dynamic_collection_creative",
    {
      description:
        "Create a DYNAMIC Collection Ad creative for a catalog: Snap fills the main Snap and the 2-4 product tiles from a product set, using a dynamic template. Creates the tiles, the product row and the COLLECTION creative (render type DYNAMIC); nothing spends and it has no status. Then create an ad squad with ad_type COLLECTION, the same product_set_id and a pixel goal (snap_create_adsquad), and use the creative_id with snap_create_ad. Use this for catalog Collection ads. Not for a Collection built from your own pictures and links (use snap_create_collection_creative), and not for a catalog ad that opens one web page (snap_create_creative with creative_type DYNAMIC_PRODUCT). Built from Snap's Dynamic Collections Ads guide; not yet run on a live account.",
      shape: {
        name: z.string(),
        headline: z.string().describe("Max 34 characters"),
        dynamic_template_id: id().describe("A dynamic template of this ad account (snap_list_dynamic_templates or snap_create_dynamic_template)"),
        product_set_id: id().describe("A product set of this organization's catalog (snap_list_product_sets). The ad squad must use the same one."),
        button_label: z.enum(WEB_VIEW_CTAS).default("SHOP_NOW").describe("Label of the product row"),
        tile_count: z.number().int().min(DYNAMIC_TILES_MIN).max(DYNAMIC_TILES_MAX).default(3).describe("How many product tiles (2 to 4); Snap picks the products"),
        brand_name: z.string().optional().describe("Max 25 characters. Only needed if Snap asks for it; the brand profile is used otherwise."),
        profile_id: id().optional(),
      },
      repeatGuard: true,
    },
    async ({ name, headline, dynamic_template_id, product_set_id, button_label, tile_count, brand_name, profile_id }) => {
      const adAccountId = account();
      const profileId = await brandProfile(profile_id);
      const tileNames = Array.from({ length: tile_count }, (_, i) => `${name} - tile ${i + 1}`);
      const tiles = tileNames.map((tileName) => buildDynamicCreativeElement({ adAccountId, name: tileName }));
      // check everything now, with placeholder ids, so nothing is created if a value is wrong
      buildDynamicInteractionZone({ adAccountId, name: `${name} - products`, headline: button_label, creativeElementIds: tiles.map((_, i) => `placeholder-${i}`) });
      buildDynamicCollectionCreative({ adAccountId, profileId, name, headline, brandName: brand_name, interactionZoneId: "placeholder", templateId: dynamic_template_id, productSetId: product_set_id });
      await ownProductSet(product_set_id);
      const template = await client.getEntity("dynamic_template", dynamic_template_id);
      if (!template.ad_account_id) throw new Error("Snap did not say which ad account that dynamic template belongs to, so it cannot be verified; refusing to use it.");
      if (template.ad_account_id !== adAccountId) throw new Error("That dynamic template belongs to another ad account; refusing to use it.");
      return {
        targetIds: [dynamic_template_id, product_set_id],
        state: { template: template.id },
        preview: {
          applied: false,
          dry_run: true,
          would_create: { dynamic_collection: name, headline: headline.trim(), button_label, product_tiles: tile_count, template: template.name, product_set_id, ...(brand_name ? { brand_name } : {}) },
          note: "Nothing created. The ad squad that runs it must be a COLLECTION squad with the same product_set_id. Tiles and the product row cannot be edited afterwards. Re-run with confirm=true.",
        },
        execute: async () => {
          const done = { product_tile_ids: [] };
          try {
            for (const el of tiles) done.product_tile_ids.push((await client.createEntity("creative_element", el)).id);
            done.interaction_zone_id = (await client.createEntity("interaction_zone", buildDynamicInteractionZone({ adAccountId, name: `${name} - products`, headline: button_label, creativeElementIds: done.product_tile_ids }))).id;
            done.collection_creative_id = (await client.createEntity("creative", buildDynamicCollectionCreative({ adAccountId, profileId, name, headline, brandName: brand_name, interactionZoneId: done.interaction_zone_id, templateId: dynamic_template_id, productSetId: product_set_id }))).id;
          } catch (e) {
            throw new Error(`${e.message}. Created so far (none of it delivers by itself): ${JSON.stringify(done)}`);
          }
          return { applied: true, ...done, next: "Create an ad squad with ad_type COLLECTION, product_set_id and a pixel goal, then use collection_creative_id with snap_create_ad (ad type COLLECTION); the ad is created PAUSED." };
        },
      };
    },
  );

  write(
    "snap_influencer_ad",
    {
      description: "Full influencer flow in one step: claim a creator ad code, wait for the media, create a WEB_VIEW creative, and create a PAUSED ad in the given ad squad. Claiming is one-way (single-use code). Previews (nothing sent) unless confirm=true.",
      shape: { ad_code: z.string(), adsquad_id: id(), name: z.string().describe("Used for the creative and the ad, e.g. 'Paid - handle - SKU'"), headline: z.string(), url: z.string(), call_to_action: z.string().default("SHOP_NOW"), profile_id: id().optional() },
      repeatGuard: true,
    },
    async ({ ad_code, adsquad_id, name, headline, url, call_to_action, profile_id }) => {
      const code = validateAdCode(ad_code);
      const profileId = await brandProfile(profile_id);
      const adAccountId = account();
      const squad = await client.getEntity("adsquad", adsquad_id);
      buildCreative({ adAccountId, profileId, mediaId: "preview", name, headline, callToAction: call_to_action, url });
      return {
        targets: [{ entity: "adsquad", obj: squad }],
        state: { squad },
        preview: { applied: false, dry_run: true, will_do: ["claim ad code (one-way, single-use)", "wait for media READY", "create WEB_VIEW creative", "create PAUSED ad"], in_adsquad: { name: squad.name, status: squad.status }, creative: { name, headline, cta: call_to_action, url }, note: "Nothing was sent. Re-run with confirm=true." },
        execute: async () => ({ applied: true, ...(await runInfluencerFlow({ client, adAccountId, profileId, adCode: code, adSquadId: adsquad_id, name, headline, callToAction: call_to_action, url, logFile })), status: "PAUSED" }),
      };
    },
  );
}
