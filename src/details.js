// More read-only lists in one tool, so the AI's tool list stays short: invoices, transactions, lead forms, mobile apps, event details,
// interaction zones, offer disclaimers, phone numbers, sponsored content, organizations, organization pixels, media stats and catalog
// products. For each, Snapchat's path is tried in a few likely spellings; the first that answers wins, and if none does the answer says
// which were tried instead of failing. Nothing here writes. Contact details are masked: the answer lands in a chat history.

const EMAIL = /[^\s@]+@[^\s@]+\.[^\s@]+/;
const SENSITIVE_KEY = /email|phone|address|street|postal|zip|first_name|last_name|full_name|contact|birth|ssn|tax/i;
const reason = (e) => String(e?.message ?? e).replace(/\s+/g, " ").slice(0, 140);

export function maskValue(key, value) {
  const s = String(value);
  if (EMAIL.test(s)) return s.replace(/([^\s@])[^\s@]*@/, "$1***@");
  const digits = s.replace(/\D/g, "");
  if (/phone/i.test(key) && digits.length >= 6) return `***${digits.slice(-4)}`;
  return s.length <= 1 ? "*" : `${s[0]}***`;
}

// One tidy row: plain values only (nested objects are dropped), money in micros turned into whole units, contact details masked.
export function tidyRow(obj) {
  const row = {};
  for (const [k, v] of Object.entries(obj ?? {})) {
    if (v === null || v === undefined) continue;
    if (typeof v === "object" && !Array.isArray(v)) continue;
    if (Array.isArray(v)) {
      if (v.length && v.every((x) => ["string", "number", "boolean"].includes(typeof x))) row[k] = SENSITIVE_KEY.test(k) ? v.slice(0, 5).map((x) => maskValue(k, x)) : v.slice(0, 8);
      continue;
    }
    if (/_micro$/.test(k) && typeof v === "number") { row[k.replace(/_micro$/, "")] = v / 1e6; continue; }
    row[k] = SENSITIVE_KEY.test(k) || (typeof v === "string" && EMAIL.test(v)) ? maskValue(k, v) : v;
  }
  return row;
}

// The rows of an answer whatever the list is called: the first list in it that is not paging or a status.
export function rowsOf(data) {
  for (const [k, v] of Object.entries(data ?? {})) {
    if (!Array.isArray(v) || k === "paging") continue;
    return v.map((r) => {
      if (r && typeof r === "object") {
        const inner = Object.entries(r).find(([ik, iv]) => iv && typeof iv === "object" && !Array.isArray(iv) && !/status|paging/.test(ik));
        return inner ? inner[1] : r;
      }
      return r;
    });
  }
  return [];
}

export const WHAT = {
  invoices: { about: "invoices (billing history)", paths: ({ acc, org, billing }) => [`/adaccounts/${acc}/invoices`, `/organizations/${org}/invoices`, ...billing.map((b) => `/billingcenters/${b}/invoices`)] },
  transactions: { about: "payments and charges", paths: ({ acc, org, funding }) => [`/adaccounts/${acc}/transactions`, `/organizations/${org}/transactions`, ...funding.map((f) => `/fundingsources/${f}/transactions`)] },
  lead_forms: { about: "lead generation forms", paths: ({ acc }) => [`/adaccounts/${acc}/lead_generation_forms`, `/adaccounts/${acc}/leadgenforms`] },
  leads_summary: { about: "how many leads came in (no contact details)", countOnly: true, paths: ({ acc }) => [`/adaccounts/${acc}/leads_report`, `/adaccounts/${acc}/leads`] },
  mobile_apps: { about: "the organization's mobile apps", paths: ({ org, acc }) => [`/organizations/${org}/mobile_apps`, `/organizations/${org}/apps`, `/adaccounts/${acc}/mobile_apps`] },
  event_details: { about: "event details (for event ads)", paths: ({ acc }) => [`/adaccounts/${acc}/event_details`] },
  interaction_zones: { about: "interaction zones", paths: ({ acc }) => [`/adaccounts/${acc}/interaction_zones`] },
  offer_disclaimers: { about: "offer disclaimers", paths: ({ acc }) => [`/adaccounts/${acc}/offer_disclaimers`] },
  phone_numbers: { about: "phone numbers (for click-to-call ads), masked", paths: ({ org, acc }) => [`/organizations/${org}/phone_numbers`, `/adaccounts/${acc}/phone_numbers`] },
  sponsored_content: { about: "sponsored content", paths: ({ acc, org }) => [`/adaccounts/${acc}/sponsored_content`, `/organizations/${org}/sponsored_content`] },
  organizations: { about: "the organizations this login belongs to", paths: () => ["/me/organizations"] },
  organization_pixels: { about: "pixels across the whole organization", paths: ({ org }) => [`/organizations/${org}/pixels`] },
  media_stats: { about: "performance of one media file (pass id)", needsId: true, paths: ({ id }) => [`/media/${id}/stats`] },
  catalog_products: { about: "products in a catalog (pass the catalog id)", needsId: true, paths: ({ id }) => [`/catalogs/${id}/products`] },
};

export async function accountDetails(client, { adAccountId, what, id, limit = 50 }) {
  const spec = WHAT[what];
  if (!spec) throw new Error(`what must be one of ${Object.keys(WHAT).join(", ")}`);
  if (spec.needsId && !id) throw new Error(`id is required for ${what} (${spec.about})`);
  const acct = (await client.request("GET", `/adaccounts/${adAccountId}`)).adaccounts?.[0]?.adaccount ?? {};
  const org = acct.organization_id;
  const ctx = { acc: adAccountId, org, id, funding: acct.funding_source_ids ?? [], billing: [] };
  if (!org && spec.paths({ ...ctx, org: "x" }).some((p) => p.includes("/organizations/x/")) && !spec.paths({ ...ctx, org: "x" }).some((p) => !p.includes("/organizations/x/"))) {
    return { what, could_not_read: ["This ad account did not say which organization it belongs to."] };
  }
  if (what === "invoices" && org) {
    try { ctx.billing = (await client.listPaged(`/organizations/${org}/billingcenters`, "billingcenter")).items.map((b) => b?.id).filter(Boolean).slice(0, 5); } catch { ctx.billing = []; }
  }
  const tried = [];
  for (const path of spec.paths(ctx).filter((p) => !p.includes("/undefined/") && !p.includes("/organizations/undefined"))) {
    try {
      const data = await client.request("GET", path, { query: { limit: Math.min(Math.max(limit, 1), 200) } });
      const rows = rowsOf(data);
      return {
        what,
        about: spec.about,
        source: path,
        count: rows.length,
        ...(spec.countOnly ? {} : { items: rows.slice(0, limit).map(tidyRow) }),
        ...(rows.length > limit ? { note: `${rows.length} found; the first ${limit} are shown.` } : {}),
      };
    } catch (e) {
      tried.push(`${path}: ${reason(e)}`);
    }
  }
  return { what, about: spec.about, could_not_read: tried, note: "Snapchat did not answer on any of these paths for this login. It may not be offered for this account or login. Invoices and payments are also in Ads Manager." };
}
