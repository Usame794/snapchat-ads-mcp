// Builders for lead generation (a form plus a LEAD_GENERATION creative) and for App Install and Deep Link creatives. Field names and
// limits follow Snap's Marketing API reference (Lead Generation Ads Guide, Creatives). Creatives have no status and never spend by
// themselves; ads made from them are always created PAUSED.

const text = (label, value, max) => {
  const v = String(value ?? "").trim();
  if (!v) throw new Error(`${label} is required`);
  if (v.length > max) throw new Error(`${label} is ${v.length} characters; Snap allows ${max}`);
  return v;
};
const https = (label, url) => {
  if (!/^https:\/\/[^\s]+$/.test(String(url ?? ""))) throw new Error(`${label} must be an https:// address`);
  return String(url);
};

export const LEAD_FIELD_TYPES = ["FIRST_NAME", "LAST_NAME", "EMAIL", "PHONE_NUMBER", "ADDRESS", "POSTAL_CODE", "BIRTHDAY_DATE", "JOB_TITLE", "COMPANY_NAME"];
export const CUSTOM_QUESTION_TYPES = ["TEXT", "DATE", "MULTIPLE_CHOICE_SINGLE_SELECTION", "MULTIPLE_CHOICE_MULTI_SELECTION"];
export const LEAD_END_PAGE_CTAS = ["VIEW_WEBSITE", "BOOK_NOW", "LEARN_MORE", "DONATE", "SPECIAL_OFFER", "SCHEDULE_NOW", "BUY_TICKETS", "TEST_DRIVE", "APPLY_NOW", "GET_COUPON", "CLAIM_SAMPLE", "FREE_TRIAL"];
export const LEAD_CTAS = ["APPLY_NOW", "MORE", "BOOK_NOW", "GET_NOW", "SIGN_UP", "TEST_DRIVE", "REQUEST_APPOINTMENT", "REQUEST_QUOTE", "FREE_TRIAL", "CLAIM_SAMPLE", "GET_COUPON"];
export const APP_INSTALL_CTAS = ["BOOK_NOW", "DONATE", "DOWNLOAD", "GET_NOW", "INSTALL_NOW", "ORDER_NOW", "PLAY", "SHOP_NOW", "SIGN_UP", "TRY", "USE_APP", "VIEW", "WATCH", "VOTE", "DIRECTIONS", "PLAY_GAME"];
export const DEEP_LINK_CTAS = ["DONATE", "PLAY", "SHOP_NOW", "SIGN_UP", "USE_APP", "MORE", "OPEN_APP", "TRY", "WATCH", "VIEW_PROFILE", "VOTE", "DIRECTIONS", "PRE_REGISTER", "PLAY_GAME", "DOWNLOAD", "INSTALL_NOW", "GET_NOW", "BOOK_NOW", "ORDER_NOW", "FOLLOW", "VIEW", "CHAT"];

// A lead generation form. `fields` are the standard questions by type; `questions` are custom ones.
export function buildLeadForm({ adAccountId, name, title, description, fields, questions = [], privacyPolicyUrl, legal, bannerMediaId, endPage }) {
  if (!Array.isArray(fields) || !fields.length) throw new Error("fields is required, for example [\"FIRST_NAME\", \"LAST_NAME\", \"EMAIL\"]");
  const unknown = fields.filter((f) => !LEAD_FIELD_TYPES.includes(f));
  if (unknown.length) throw new Error(`Unknown form field(s) ${unknown.join(", ")}. Use ${LEAD_FIELD_TYPES.join(", ")}; ask custom questions with questions.`);
  if (new Set(fields).size !== fields.length) throw new Error("fields lists the same field twice");
  if (!fields.includes("FIRST_NAME") || !fields.includes("LAST_NAME")) throw new Error("Snap requires FIRST_NAME and LAST_NAME in every lead form");
  if (!fields.includes("EMAIL") && !fields.includes("PHONE_NUMBER")) throw new Error("Snap requires EMAIL or PHONE_NUMBER (or both) in every lead form");
  if (fields.includes("ADDRESS") && fields.includes("POSTAL_CODE")) throw new Error("ADDRESS and POSTAL_CODE cannot both be in the same form");
  const form_fields = fields.map((type) => ({ type }));
  for (const [i, q] of (questions ?? []).entries()) {
    if (!CUSTOM_QUESTION_TYPES.includes(q.type)) throw new Error(`question ${i + 1}: type must be one of ${CUSTOM_QUESTION_TYPES.join(", ")}`);
    const custom = { type: q.type, description: text(`question ${i + 1} text`, q.text, 200) };
    if (q.type.startsWith("MULTIPLE_CHOICE")) {
      if (!Array.isArray(q.options) || q.options.length < 2) throw new Error(`question ${i + 1}: give at least 2 options`);
      custom.multiple_choice_options = q.options.map((o, j) => ({ choice_description: text(`question ${i + 1} option ${j + 1}`, o, 80) }));
    } else if (q.options?.length) {
      throw new Error(`question ${i + 1}: options are only for multiple choice questions`);
    }
    form_fields.push({ type: "CUSTOM", custom_form_field_properties: custom });
  }
  const form = {
    ad_account_id: adAccountId,
    name: text("name", name, 375),
    title: text("title", title, 25),
    description: text("description", description, 180),
    form_fields,
  };
  if (privacyPolicyUrl) form.privacy_policy_url = https("privacy_policy_url", privacyPolicyUrl);
  if (legal) {
    const consent = (legal.consents ?? []).map((c, i) => ({ consent_description: text(`consent ${i + 1}`, c.text, 200), required: c.required !== false }));
    if (consent.length > 2) throw new Error("A form can have at most 2 consent checkboxes");
    form.legal_disclosures = { title: text("legal title", legal.title, 35), description: text("legal description", legal.description, 80), ...(consent.length ? { consent_form_fields: consent } : {}) };
  }
  if (bannerMediaId) form.banner_media_id = bannerMediaId;
  // Snap requires a default end page (headline + description) on every form; the field is `default_end_page` (seen on forms made in Ads Manager).
  form.default_end_page = {
    headline: text("end page headline", endPage?.headline ?? "Thanks for signing up", 40),
    description: text("end page description", endPage?.description ?? "We will be in touch soon.", 200),
  };
  // Optional button after submit: `end_page_properties` (call_to_action + url).
  if (endPage?.call_to_action || endPage?.url) {
    if (!endPage.call_to_action || !endPage.url) throw new Error("end_page button needs both call_to_action and url");
    if (!LEAD_END_PAGE_CTAS.includes(endPage.call_to_action)) throw new Error(`end page call_to_action must be one of ${LEAD_END_PAGE_CTAS.join(", ")}`);
    form.end_page_properties = { call_to_action: endPage.call_to_action, url: https("end page url", endPage.url) };
  }
  return form;
}

// The creative of a lead ad: a top snap (image or video) that opens the form.
export function buildLeadCreative({ adAccountId, profileId, mediaId, name, headline, brandName, callToAction = "SIGN_UP", formId }) {
  if (!LEAD_CTAS.includes(callToAction)) throw new Error(`call_to_action for a lead ad must be one of ${LEAD_CTAS.join(", ")}`);
  if (!formId) throw new Error("lead_form_id is required (create one with snap_create_lead_form)");
  return {
    ad_account_id: adAccountId,
    name: text("name", name, 375),
    type: "LEAD_GENERATION",
    headline: text("headline", headline, 34),
    brand_name: text("brand_name", brandName, 32),
    shareable: true,
    call_to_action: callToAction,
    top_snap_media_id: mediaId,
    profile_properties: { profile_id: profileId },
    lead_generation_form_id: formId,
  };
}

// An App Install creative (the swipe-up goes to the app store) or a Deep Link creative (the swipe-up opens a screen of an installed app).
export function buildAppCreative({ adAccountId, profileId, type, mediaId, name, headline, brandName, callToAction, appName, iosAppId, androidAppUrl, iconMediaId, deepLinkUri, fallbackType, fallbackUrl }) {
  if (!["APP_INSTALL", "DEEP_LINK"].includes(type)) throw new Error("creative_type must be APP_INSTALL or DEEP_LINK");
  const ctas = type === "APP_INSTALL" ? APP_INSTALL_CTAS : DEEP_LINK_CTAS;
  const cta = callToAction ?? (type === "APP_INSTALL" ? "INSTALL_NOW" : "OPEN_APP");
  if (!ctas.includes(cta)) throw new Error(`call_to_action for a ${type} creative must be one of ${ctas.join(", ")}`);
  if (!iosAppId && !androidAppUrl) throw new Error("Give ios_app_id (the App Store id) or android_app_url (the Google Play id, such as com.example.app), or both");
  if (androidAppUrl && !/^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z0-9_]+)+$/.test(androidAppUrl)) throw new Error("android_app_url is the Google Play id, such as com.example.app");
  if (iosAppId && !/^\d{5,}$/.test(String(iosAppId))) throw new Error("ios_app_id is the numeric App Store id, such as 447188370");
  const props = { app_name: text("app_name", appName, 30), icon_media_id: iconMediaId, ...(iosAppId ? { ios_app_id: String(iosAppId) } : {}), ...(androidAppUrl ? { android_app_url: androidAppUrl } : {}) };
  if (!iconMediaId) throw new Error("icon_media_id is required: a square PNG of the app icon, 200 to 2000 px, uploaded with snap_upload_media_from_url");
  const creative = {
    ad_account_id: adAccountId,
    name: text("name", name, 375),
    type,
    headline: text("headline", headline, 34),
    brand_name: text("brand_name", brandName, 32),
    shareable: true,
    call_to_action: cta,
    top_snap_media_id: mediaId,
    profile_properties: { profile_id: profileId },
  };
  if (type === "APP_INSTALL") {
    creative.app_install_properties = props;
  } else {
    props.deep_link_uri = text("deep_link_uri", deepLinkUri, 2000);
    if (fallbackType) {
      if (!["APP_INSTALL", "WEB_SITE"].includes(fallbackType)) throw new Error("fallback_type must be APP_INSTALL or WEB_SITE");
      props.fallback_type = fallbackType;
      if (fallbackType === "WEB_SITE") props.web_view_fallback_url = https("fallback_url", fallbackUrl);
    }
    creative.deep_link_properties = props;
  }
  return creative;
}
