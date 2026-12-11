// Lead generation forms, lead ads, App Install and Deep Link creatives.
// Registered from registerTools() in ../tools.js, in the same order the tools had before the split.
import { getMedia } from "../influencer.js";
import { APP_INSTALL_CTAS, CUSTOM_QUESTION_TYPES, DEEP_LINK_CTAS, LEAD_CTAS, LEAD_END_PAGE_CTAS, LEAD_FIELD_TYPES, buildAppCreative, buildLeadCreative, buildLeadForm } from "../lead-app-formats.js";
import { z } from "zod";
import { id } from "./shared.js";

export function registerLeadAndAppAds(ctx) {
  const { account, brandProfile, client, write } = ctx;

  // ---- Lead generation, App Install and Deep Link ads. Built from Snap's reference; creatives never spend, ads are created PAUSED.
  const ownMedia = async (mediaId, label) => {
    const media = await getMedia(client, mediaId);
    if (media.media_status !== "READY") throw new Error(`${label} media is ${media.media_status}, not READY yet`);
    return media;
  };

  write(
    "snap_create_lead_form",
    {
      description:
        "Create a lead generation form (the questions people answer in a lead ad): standard fields by type, custom questions, a privacy policy link, legal text and consent boxes, an optional banner image and end page. Snap requires FIRST_NAME and LAST_NAME and EMAIL or PHONE_NUMBER. Nothing spends. Then use snap_create_lead_creative.",
      shape: {
        name: z.string().describe("Form name"),
        title: z.string().describe("Shown above the questions, max 25 characters"),
        description: z.string().describe("Shown before the questions, max 180 characters"),
        fields: z.array(z.enum(LEAD_FIELD_TYPES)).min(1).describe("Standard questions, e.g. FIRST_NAME, LAST_NAME, EMAIL"),
        questions: z.array(z.object({ type: z.enum(CUSTOM_QUESTION_TYPES), text: z.string(), options: z.array(z.string()).optional().describe("For multiple choice") }).strict()).max(10).optional().describe("Custom questions"),
        privacy_policy_url: z.string().optional().describe("https:// link to your privacy policy"),
        legal: z.object({ title: z.string().describe("Max 35 characters"), description: z.string().describe("Max 80 characters"), consents: z.array(z.object({ text: z.string(), required: z.boolean().default(true) }).strict()).max(2).optional() }).strict().optional().describe("Legal text shown with the form, with up to 2 consent boxes"),
        banner_media_id: id().optional().describe("A READY banner image, 75:23 (750x230 to 1875x575 px, up to 5 MB)"),
        end_page: z.object({ headline: z.string().optional().describe("Thank-you headline (default: Thanks for signing up)"), description: z.string().optional().describe("Thank-you text (default: We will be in touch soon.)"), call_to_action: z.enum(LEAD_END_PAGE_CTAS).optional().describe("Optional button, needs url"), url: z.string().optional() }).strict().optional().describe("What people see after sending the form"),
      },
      repeatGuard: true,
    },
    async (a) => {
      const obj = buildLeadForm({ adAccountId: account(), name: a.name, title: a.title, description: a.description, fields: a.fields, questions: a.questions, privacyPolicyUrl: a.privacy_policy_url, legal: a.legal, bannerMediaId: a.banner_media_id, endPage: a.end_page });
      const banner = a.banner_media_id ? await ownMedia(a.banner_media_id, "Banner") : null;
      return {
        ...(banner ? { targets: [{ entity: "media", obj: banner }] } : {}),
        state: { banner: banner?.id ?? null },
        preview: { applied: false, dry_run: true, would_create: { name: obj.name, title: obj.title, standard_fields: a.fields, custom_questions: (a.questions ?? []).map((q) => q.text), privacy_policy: obj.privacy_policy_url ?? null, consent_boxes: obj.legal_disclosures?.consent_form_fields?.length ?? 0, banner: banner?.id ?? null }, note: "Nothing created. Re-run with confirm=true." },
        execute: async () => {
          const created = await client.createEntity("lead_generation_form", obj);
          return { applied: true, lead_form_id: created.id, name: created.name };
        },
      };
    },
  );

  write(
    "snap_create_lead_creative",
    {
      description:
        "Create a lead generation creative: a READY image or video that opens a lead form (from snap_create_lead_form). Then snap_create_ad in an ad squad made for LEAD_GENERATION ads (snap_create_adsquad with goal LEAD_FORM_SUBMISSIONS). Nothing spends.",
      shape: {
        media_id: id().describe("The READY image or video"),
        name: z.string(),
        headline: z.string().describe("Max 34 characters"),
        brand_name: z.string().describe("Max 32 characters"),
        lead_form_id: id().describe("A form from snap_create_lead_form"),
        call_to_action: z.enum(LEAD_CTAS).default("SIGN_UP"),
        profile_id: id().optional(),
      },
      repeatGuard: true,
    },
    async (a) => {
      const obj = buildLeadCreative({ adAccountId: account(), profileId: await brandProfile(a.profile_id), mediaId: a.media_id, name: a.name, headline: a.headline, brandName: a.brand_name, callToAction: a.call_to_action, formId: a.lead_form_id });
      const media = await ownMedia(a.media_id, "The");
      const forms = (await client.listPaged(`/adaccounts/${account()}/lead_generation_forms`, "lead_generation_form")).items;
      if (!forms.some((f) => f.id === a.lead_form_id)) throw new Error("That lead form is not in this ad account (or does not exist). Create one with snap_create_lead_form.");
      return {
        targets: [{ entity: "media", obj: media }],
        state: { media: media.id, form: a.lead_form_id },
        preview: { applied: false, dry_run: true, would_create: { type: obj.type, name: obj.name, headline: obj.headline, brand_name: obj.brand_name, cta: obj.call_to_action, lead_form_id: a.lead_form_id, media: media.id, media_type: media.type }, note: "Nothing created. Re-run with confirm=true." },
        execute: async () => {
          const created = await client.createEntity("creative", obj);
          return { applied: true, creative_id: created.id, name: created.name };
        },
      };
    },
  );

  write(
    "snap_create_app_creative",
    {
      description:
        "Create an App Install creative (swipe-up goes to the app store) or a Deep Link creative (swipe-up opens a screen of the installed app) from a READY image or video and a square PNG app icon. Give ios_app_id and/or android_app_url. Then snap_create_ad in an ad squad made for that ad type (snap_create_adsquad with ad_type APP_INSTALL or DEEP_LINK). Nothing spends.",
      shape: {
        creative_type: z.enum(["APP_INSTALL", "DEEP_LINK"]),
        media_id: id().describe("The READY image or video"),
        icon_media_id: id().describe("READY square PNG of the app icon, 200 to 2000 px"),
        name: z.string(),
        headline: z.string().describe("Max 34 characters"),
        brand_name: z.string().describe("Max 32 characters"),
        app_name: z.string().describe("Max 30 characters"),
        ios_app_id: z.string().optional().describe("Numeric App Store id, e.g. 447188370"),
        android_app_url: z.string().optional().describe("Google Play id, e.g. com.example.app"),
        call_to_action: z.enum([...new Set([...APP_INSTALL_CTAS, ...DEEP_LINK_CTAS])]).optional().describe("Defaults to INSTALL_NOW (App Install) or OPEN_APP (Deep Link)"),
        deep_link_uri: z.string().optional().describe("Deep Link only: the address that opens the screen in the app"),
        fallback_type: z.enum(["APP_INSTALL", "WEB_SITE"]).optional().describe("Deep Link only: what people without the app get"),
        fallback_url: z.string().optional().describe("Deep Link with fallback_type WEB_SITE: https:// page"),
        profile_id: id().optional(),
      },
      repeatGuard: true,
    },
    async (a) => {
      const obj = buildAppCreative({ adAccountId: account(), profileId: await brandProfile(a.profile_id), type: a.creative_type, mediaId: a.media_id, name: a.name, headline: a.headline, brandName: a.brand_name, callToAction: a.call_to_action, appName: a.app_name, iosAppId: a.ios_app_id, androidAppUrl: a.android_app_url, iconMediaId: a.icon_media_id, deepLinkUri: a.deep_link_uri, fallbackType: a.fallback_type, fallbackUrl: a.fallback_url });
      const media = await ownMedia(a.media_id, "The");
      const icon = await ownMedia(a.icon_media_id, "The icon");
      return {
        targets: [{ entity: "media", obj: media }, { entity: "media", obj: icon }],
        state: { media: media.id, icon: icon.id },
        preview: { applied: false, dry_run: true, would_create: { type: obj.type, name: obj.name, headline: obj.headline, brand_name: obj.brand_name, app_name: a.app_name, ios_app_id: a.ios_app_id ?? null, android_app_url: a.android_app_url ?? null, cta: obj.call_to_action, ...(obj.deep_link_properties ? { deep_link_uri: obj.deep_link_properties.deep_link_uri } : {}), media: media.id }, note: "Nothing created. Re-run with confirm=true." },
        execute: async () => {
          const created = await client.createEntity("creative", obj);
          return { applied: true, creative_id: created.id, name: created.name };
        },
      };
    },
  );
}
