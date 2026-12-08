// Find things by name. Most actions need an id, and ids are what people do not have. One search across campaigns, ad squads and
// (optionally) ads, with the parent names, so the next step can use the id. Read-only.

// Lower case, no accents, Arabic letter variants folded together, so "أحمد", "احمد" and "Ahmed" style differences do not hide a match.
export function normalize(text) {
  return String(text ?? "")
    .normalize("NFKD")
    .replace(/[̀-ͯـً-ٟ]/g, "") // accents, tatweel, Arabic marks
    .replace(/[آأإ]/g, "ا") // alef variants
    .replace(/ى/g, "ي") // alef maqsura -> yeh
    .replace(/ة/g, "ه") // teh marbuta -> heh
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

const ENTITY = { campaign: "campaigns", adsquad: "adsquads", ad: "ads" };

// Every word typed must appear in the name (in any order).
export const matchesAll = (name, words) => {
  const n = normalize(name);
  return words.every((w) => n.includes(w));
};

export async function findByName(client, { adAccountId, query, types = ["campaign", "adsquad"], status, limit = 25, maxPages = 20 }) {
  const q = normalize(query);
  if (!q) throw new Error("Give some text to search for.");
  const words = q.split(" ");
  const wanted = [...new Set(types)].filter((t) => ENTITY[t]);
  if (!wanted.length) throw new Error("types must include campaign, adsquad or ad.");
  const lists = {};
  const notes = [];
  for (const t of wanted) {
    const r = await client.listPaged(`/adaccounts/${adAccountId}/${ENTITY[t]}`, t, { maxPages });
    lists[t] = r.items.map((x) => x[t] ?? x);
    if (!r.complete) notes.push(`The ${ENTITY[t]} list is incomplete (${r.reason}); more items may exist that were not searched. A search that finds nothing proves nothing here: if you have the id, use snap_get_entity, or search deeper with max_pages (up to 100).`);
  }
  // Parent names: campaigns for squads, squads for ads. Looked up in what was fetched, or fetched when only the child type was asked for.
  const campaigns = Object.fromEntries((lists.campaign ?? []).map((c) => [c.id, c.name]));
  const squads = Object.fromEntries((lists.adsquad ?? []).map((s) => [s.id, s]));
  const rows = [];
  const add = (type, x) => {
    const parentSquad = type === "ad" ? squads[x.ad_squad_id] : null;
    rows.push({
      type,
      id: x.id,
      name: x.name,
      status: x.status,
      ...(type !== "campaign" ? { campaign: campaigns[type === "ad" ? parentSquad?.campaign_id : x.campaign_id] ?? null } : {}),
      ...(type === "ad" ? { adsquad: parentSquad?.name ?? null } : {}),
      ...(type === "adsquad" && x.daily_budget_micro ? { daily_budget: x.daily_budget_micro / 1e6 } : {}),
    });
  };
  for (const t of wanted) {
    for (const x of lists[t]) {
      if (status && x.status !== status) continue;
      if (x.id === String(query).trim() || matchesAll(x.name, words)) add(t, x); // a name search, or the exact id
    }
  }
  const rank = (r) => {
    const n = normalize(r.name);
    return (n === q ? 0 : n.startsWith(q) ? 1 : 2) * 10 + (r.status === "ACTIVE" ? 0 : 1) + (r.type === "campaign" ? 0 : r.type === "adsquad" ? 0.1 : 0.2);
  };
  rows.sort((a, b) => rank(a) - rank(b) || String(a.name).localeCompare(String(b.name)));
  const shown = rows.slice(0, limit);
  if (rows.length > limit) notes.push(`${rows.length} items match; showing the first ${limit}. Add words to narrow the search.`);
  const next = shown.length === 1 ? { use_this_id: shown[0].id, type: shown[0].type } : null;
  return { query, searched: wanted, total_matching: rows.length, returned: shown.length, items: shown, ...(next ? { next } : {}), ...(notes.length ? { notes } : {}) };
}
