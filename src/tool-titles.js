// A short human title for every tool, made from its name ("snap_list_campaigns" -> "List campaigns"). MCP directories and some apps show the
// title instead of the name, and ask for one on every tool. A tool that sets its own title keeps it (see documented() in tools.js).
const WORDS = {
  adsquad: "ad squad", adsquads: "ad squads", capi: "Conversions API", roas: "ROAS", api: "API", url: "URL", urls: "URLs", csv: "CSV", id: "ID", ids: "IDs",
  ui: "UI", cpa: "CPA", ad: "ad", ads: "ads", sku: "SKU", skus: "SKUs", utm: "UTM", gdpr: "GDPR",
};

export function toolTitle(name) {
  const words = String(name).replace(/^snap_/, "").split("_").filter(Boolean).map((w) => WORDS[w] ?? w);
  const text = words.join(" ").trim();
  if (!text) return String(name);
  return text.charAt(0).toUpperCase() + text.slice(1);
}
