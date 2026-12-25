// Read-only account audit, review issues, pixel health and period comparison.
import { breakdownReport, summarizeRow, LEAD_FIELDS } from "./report.js";

async function pages(client, path, entity, { limit = 200, maxPages = 12 } = {}) {
  const out = [];
  let cursor;
  for (let i = 0; i < maxPages; i++) {
    const data = await client.request("GET", path, { query: { limit, cursor } });
    for (const row of data[entity] ?? []) out.push(row[entity.slice(0, -1)] ?? row);
    const next = data.paging?.next_link;
    if (!next) break;
    cursor = new URL(next).searchParams.get("cursor");
    if (!cursor) break;
    if (i === maxPages - 1) out.incomplete = true; // more pages exist than this read was allowed to take
  }
  return out;
}

export const hasBuyerExclusion = (squad) =>
  (squad.targeting?.segments ?? []).some((s) => s.operation === "EXCLUDE" && (s.segment_id ?? []).length) || (squad.targeting?.product_audiences ?? []).length > 0;

export function judgeSquad({ squad, campaign, row, thresholds }) {
  const issues = [];
  const spending = Boolean(row && row.spend > 0);
  if (spending && !hasBuyerExclusion(squad)) issues.push({ code: "NO_BUYER_EXCLUSION", detail: `$${row.spend} spent in the window with no excluded audiences and no product-audience (retargeting) rule` });
  if (row) {
    if (row.frequency >= thresholds.maxFrequency) issues.push({ code: "HIGH_FREQUENCY", detail: `frequency ${row.frequency} in the window (limit ${thresholds.maxFrequency})` });
    if (row.spend >= thresholds.minSpend && row.swipe_rate_pct != null && row.swipe_rate_pct < thresholds.minSwipeRatePct) issues.push({ code: "LOW_SWIPE_RATE", detail: `swipe rate ${row.swipe_rate_pct}% on $${row.spend} (floor ${thresholds.minSwipeRatePct}%): results are mostly view-through` });
    if (row.spend >= thresholds.minSpend && (row.roas ?? 0) < thresholds.minRoas) issues.push({ code: "LOW_ROAS", detail: `ROAS ${row.roas} on $${row.spend} (floor ${thresholds.minRoas})` });
    if (row.spend >= thresholds.minSpend && row.purchases === 0) issues.push({ code: "SPEND_NO_PURCHASES", detail: `$${row.spend} spent, 0 purchases` });
  }
  if (squad.status === "ACTIVE" && campaign.status !== "ACTIVE") issues.push({ code: "PARENT_NOT_ACTIVE", detail: `campaign is ${campaign.status}, so this squad cannot deliver` });
  return issues;
}

export async function healthCheck(client, { adAccountId, start_time, end_time, thresholds = {} }) {
  const th = { maxFrequency: 5, minSwipeRatePct: 0.15, minSpend: 100, minRoas: 3, ...thresholds };
  const campaigns = (await pages(client, `/adaccounts/${adAccountId}/campaigns`, "campaigns", { maxPages: 15 })).filter((c) => c.status === "ACTIVE");
  const findings = [];
  const statsFailed = [];
  let squadsChecked = 0;
  let idle = 0;
  let unknown = 0;
  for (const campaign of campaigns) {
    const squads = (await client.listChildren("campaign", campaign.id, "adsquad")).filter((s) => s.status === "ACTIVE");
    if (!squads.length) continue;
    let rows = {};
    let haveStats = true;
    try {
      const rep = await breakdownReport(client, { entity: "campaign", id: campaign.id, breakdown: "adsquad", start_time, end_time });
      rows = Object.fromEntries(rep.rows.map((r) => [r.id, r]));
      if (rep.incomplete) statsFailed.push({ campaign_id: campaign.id, campaign: campaign.name, error: "stats were cut off (too many pages); figures are a lower bound" });
    } catch (e) {
      // Stats can fail for odd campaigns. The structural checks still run, but the failure is reported: a squad whose
      // numbers could not be read is "unknown", never "no spend" or "no issues".
      haveStats = false;
      statsFailed.push({ campaign_id: campaign.id, campaign: campaign.name, error: String(e.message).slice(0, 200) });
    }
    for (const squad of squads) {
      squadsChecked += 1;
      if (!haveStats) unknown += 1;
      else if (!(rows[squad.id]?.spend > 0)) idle += 1;
      const issues = judgeSquad({ squad, campaign, row: rows[squad.id], thresholds: th });
      if (issues.length) findings.push({ campaign: campaign.name, campaign_id: campaign.id, adsquad: squad.name, adsquad_id: squad.id, daily_budget: (squad.daily_budget_micro ?? 0) / 1e6, issues });
    }
  }
  const byCode = {};
  for (const f of findings) for (const i of f.issues) byCode[i.code] = (byCode[i.code] ?? 0) + 1;
  return {
    window: { start_time, end_time },
    thresholds: th,
    active_campaigns: campaigns.length,
    active_squads_checked: squadsChecked,
    active_squads_with_no_spend_in_window: idle,
    ...(statsFailed.length ? { stats_unavailable: { campaigns: statsFailed, squads_not_judged_on_performance: unknown, warning: "Performance issues for these campaigns are UNKNOWN, not absent." } } : {}),
    squads_with_issues: findings.length,
    issue_counts: byCode,
    findings,
  };
}

// Ads that are not approved, with Snap's reasons, limited to ads whose squad is ACTIVE when onlyActive is set.
export async function reviewIssues(client, { adAccountId, onlyActive = true, maxAds = 2000 }) {
  const ads = (await pages(client, `/adaccounts/${adAccountId}/ads`, "ads", { maxPages: Math.ceil(maxAds / 200) })).filter((a) => a.review_status && a.review_status !== "APPROVED");
  const out = [];
  const squadCache = new Map();
  for (const a of ads) {
    let squad = squadCache.get(a.ad_squad_id);
    if (squad === undefined) {
      try {
        squad = await client.getEntity("adsquad", a.ad_squad_id);
      } catch {
        squad = null;
      }
      squadCache.set(a.ad_squad_id, squad);
    }
    if (onlyActive && (!squad || squad.status !== "ACTIVE")) continue;
    out.push({ ad_id: a.id, name: a.name, ad_status: a.status, review_status: a.review_status, reasons: a.review_status_reasons ?? [], adsquad: squad?.name, adsquad_id: a.ad_squad_id, adsquad_status: squad?.status });
  }
  const counts = ads.reduce((m, a) => ((m[a.review_status] = (m[a.review_status] ?? 0) + 1), m), {});
  return { scanned_non_approved: ads.length, by_status: counts, shown: out.length, only_active_squads: onlyActive, items: out.slice(0, 100) };
}

export async function pixelHealth(client, pixelId) {
  const ready = await client.request("GET", `/pixels/${pixelId}/signal_readiness_scores`);
  const quality = await client.request("GET", `/pixels/${pixelId}/event_quality_scores`);
  const readiness = (ready.signal_readiness_score ?? []).map((r) => r.signal_readiness_score ?? r).map((s) => ({ use_case: s.use_case?.gbb_use_case, source: s.event_source, status: s.readiness_status, spending: s.use_case?.is_spending }));
  const events = (quality.event_quality_scores ?? []).map((r) => r.event_quality_score ?? r).map((e) => ({
    event: e.event_type,
    source: e.event_source,
    action_source: e.action_source,
    recommendations: (e.recommendations ?? []).map((x) => ({ priority: x.priority, score: x.score, title: x.title, detail: String(x.description ?? "").split("\n")[0].slice(0, 160) })).sort((a, b) => String(a.priority).localeCompare(String(b.priority))),
  }));
  const p1 = events.flatMap((e) => e.recommendations.filter((r) => r.priority === "P1").map((r) => `${e.event}/${e.source}: ${r.title}`));
  return { pixel_id: pixelId, readiness, spending_use_cases: readiness.filter((r) => r.spending), events, top_priority_issues: p1 };
}

const pct = (a, b) => (b ? Math.round(((a - b) / Math.abs(b)) * 1000) / 10 : null);

// Two windows side by side, totals or per child. Deltas are "this window vs the earlier one".
export async function compareReport(client, { entity, id, breakdown, current, previous }) {
  const run = async (w) => {
    if (breakdown) return (await breakdownReport(client, { entity, id, breakdown, ...w })).rows;
    const base = { campaign: "campaigns", adsquad: "adsquads", ad: "ads" }[entity];
    if (!base) throw new Error("entity must be campaign, adsquad or ad");
    const data = await client.request("GET", `/${base}/${id}/stats`, { query: { granularity: "TOTAL", ...w, fields: ["impressions", "spend", "swipes", "conversion_purchases", "conversion_purchases_value", "frequency", ...LEAD_FIELDS].join(",") } });
    return [summarizeRow("total", id, data.total_stats?.[0]?.total_stat?.stats)];
  };
  const [a, b] = [await run(current), await run(previous)];
  const cur = Object.fromEntries(a.map((r) => [r.id, r]));
  const prev = Object.fromEntries(b.map((r) => [r.id, r]));
  // Children that only existed in one of the two windows (stopped or new) must still show up.
  const ids = [...new Set([...a.map((r) => r.id), ...b.map((r) => r.id)])];
  const rows = ids.map((id) => {
    const base = cur[id] ?? prev[id];
    const r = cur[id] ?? summarizeRow(base.name, id, {});
    const p = prev[id] ?? summarizeRow(base.name, id, {});
    return {
      id,
      name: base.name,
      spend: { now: r.spend, before: p.spend, change_pct: pct(r.spend, p.spend) },
      purchases: { now: r.purchases, before: p.purchases, change_pct: pct(r.purchases, p.purchases) },
      roas: { now: r.roas, before: p.roas, change: r.roas != null && p.roas != null ? Math.round((r.roas - p.roas) * 100) / 100 : null },
      cpa: { now: r.cpa, before: p.cpa, change: r.cpa != null && p.cpa != null ? Math.round((r.cpa - p.cpa) * 100) / 100 : null },
      frequency: { now: r.frequency, before: p.frequency },
      ...(r.leads || p.leads ? { leads: { now: r.leads ?? 0, before: p.leads ?? 0, change_pct: pct(r.leads ?? 0, p.leads ?? 0) }, cost_per_lead: { now: r.cost_per_lead ?? null, before: p.cost_per_lead ?? null } } : {}),
      ...(r.sign_ups || p.sign_ups ? { sign_ups: { now: r.sign_ups ?? 0, before: p.sign_ups ?? 0, change_pct: pct(r.sign_ups ?? 0, p.sign_ups ?? 0) }, cost_per_sign_up: { now: r.cost_per_sign_up ?? null, before: p.cost_per_sign_up ?? null } } : {}),
      swipe_rate_pct: { now: r.swipe_rate_pct, before: p.swipe_rate_pct },
    };
  });
  rows.sort((x, y) => y.spend.now - x.spend.now);
  return { current, previous, rows };
}

// ---------- Why is it not delivering? ----------
// For each ACTIVE ad squad (or one chosen squad): did it show anything in the last days, and if not, what stops it? Read-only.
// A finding is `blocking` when it alone explains zero delivery. Snap's own words (delivery_status, targeting_reach_status) are passed
// through untouched under `snap_says`, because Snap's list of reasons is theirs to define.
const BLOCKING = new Set(["ACCOUNT_NOT_ACTIVE", "PARENT_NOT_ACTIVE", "PARENT_NOT_STARTED", "PARENT_ENDED", "NOT_STARTED", "ENDED", "NO_ADS", "NO_ACTIVE_ADS", "ADS_NOT_APPROVED", "NO_BUDGET", "NO_PIXEL"]);

export function judgeDelivery({ squad, campaign, ads, now, impressions, spend }) {
  const f = [];
  const add = (code, detail) => f.push({ code, blocking: BLOCKING.has(code), detail });
  const t = (v) => (v ? Date.parse(v) : null);
  const at = now.getTime();
  if (!campaign) add("PARENT_NOT_ACTIVE", "the campaign could not be read");
  else {
    if (campaign.status !== "ACTIVE") add("PARENT_NOT_ACTIVE", `the campaign "${campaign.name}" is ${campaign.status}; its ad squads cannot deliver`);
    if (t(campaign.start_time) && t(campaign.start_time) > at) add("PARENT_NOT_STARTED", `the campaign starts ${campaign.start_time}`);
    if (t(campaign.end_time) && t(campaign.end_time) < at) add("PARENT_ENDED", `the campaign ended ${campaign.end_time}`);
  }
  if (t(squad.start_time) && t(squad.start_time) > at) add("NOT_STARTED", `this ad squad starts ${squad.start_time}`);
  if (t(squad.end_time) && t(squad.end_time) < at) add("ENDED", `this ad squad ended ${squad.end_time}`);
  if (!squad.daily_budget_micro && !squad.lifetime_budget_micro) add("NO_BUDGET", "no daily or lifetime budget is set");
  if (/^PIXEL_/.test(squad.optimization_goal ?? "") && !squad.pixel_id) add("NO_PIXEL", `the goal is ${squad.optimization_goal} but no pixel is attached`);
  if (!ads.length) add("NO_ADS", "this ad squad has no ads");
  else {
    const active = ads.filter((a) => a.status === "ACTIVE");
    if (!active.length) add("NO_ACTIVE_ADS", `none of its ${ads.length} ad(s) is ACTIVE (they are ${[...new Set(ads.map((a) => a.status))].join(", ")})`);
    else {
      const approved = active.filter((a) => !a.review_status || a.review_status === "APPROVED");
      if (!approved.length) {
        const reasons = [...new Set(active.flatMap((a) => (a.review_status_reasons ?? []).map(String)))].slice(0, 4);
        add("ADS_NOT_APPROVED", `${active.length} active ad(s), none approved (${[...new Set(active.map((a) => a.review_status))].join(", ")})${reasons.length ? `. Snap's reasons: ${reasons.join("; ")}` : ""}`);
      } else if (approved.length < active.length) add("SOME_ADS_NOT_APPROVED", `${active.length - approved.length} of ${active.length} active ad(s) are not approved`);
    }
  }
  const says = {};
  if (squad.delivery_status !== undefined && squad.delivery_status !== null) says.delivery_status = squad.delivery_status;
  if (squad.targeting_reach_status !== undefined && squad.targeting_reach_status !== null) says.targeting_reach_status = squad.targeting_reach_status;
  const blocking = f.filter((x) => x.blocking);
  // The verdict is about the state now. Something that blocks delivery wins even if it delivered a day ago; the numbers only decide
  // between the other cases, and a squad whose numbers could not be read is not called "no delivery".
  let verdict;
  if (blocking.length) verdict = "BLOCKED";
  else if (impressions === null || impressions === undefined) verdict = "UNKNOWN_DELIVERY";
  else verdict = impressions > 0 ? "DELIVERING" : "NO_DELIVERY_NO_CLEAR_CAUSE";
  const next = [];
  if (verdict === "NO_DELIVERY_NO_CLEAR_CAUSE") {
    next.push("Nothing structural stops it. Common causes are a bid or budget too low to win auctions, an audience that is too small, or a squad that started in the last day and is still ramping up.");
    if (Object.keys(says).length) next.push("Compare with Snap's own status under snap_says.");
  }
  return { verdict, impressions, spend, findings: f, ...(Object.keys(says).length ? { snap_says: says } : {}), ...(next.length ? { next_checks: next } : {}) };
}

// Cloudflare's free plan allows 50 outgoing requests per call, and a big account (thousands of campaigns and ad squads) cannot be listed
// in full anyway. So this reads only what it needs: the one ad squad or campaign asked about, or, for the whole account, the active
// campaigns and a few of their active ad squads. It counts its own requests and never goes over REQUEST_BUDGET.
export const REQUEST_BUDGET = 44;
export async function deliveryCheck(client, { adAccountId, adsquadId, campaignId, days = 3, now = new Date(), budget = REQUEST_BUDGET, maxSquads = budget > 100 ? 80 : 15 }) {
  const end = new Date(Math.floor(now.getTime() / 3_600_000) * 3_600_000);
  const start = new Date(end.getTime() - days * 86_400_000);
  const iso = (d) => d.toISOString().replace(/\.\d+Z$/, "+00:00");
  let used = 0;
  const left = () => budget - used;
  const get = async (path, opts) => {
    if (left() <= 0) throw new Error("request budget used");
    used++;
    return client.request("GET", path, opts);
  };
  const list = async (path, entity, { maxPages = 3 } = {}) => {
    const out = [];
    let cursor;
    for (let i = 0; i < maxPages && left() > 0; i++) {
      const data = await get(path, { query: { limit: 1000, cursor } });
      for (const row of data[entity] ?? []) out.push(row[entity.slice(0, -1)] ?? row);
      const next = data.paging?.next_link;
      let nc = null;
      try { nc = next ? new URL(next).searchParams.get("cursor") : null; } catch { nc = null; }
      if (!nc) return out;
      cursor = nc;
    }
    out.incomplete = true;
    return out;
  };
  const one = async (path, entity) => {
    const data = await get(path);
    const row = (data[entity] ?? [])[0];
    return row ? (row[entity.slice(0, -1)] ?? row) : null;
  };

  const account = (await one(`/adaccounts/${adAccountId}`, "adaccounts")) ?? {};
  const campaigns = {};
  let squads = [];
  const notes = [];
  if (adsquadId) {
    const sq = await one(`/adsquads/${adsquadId}`, "adsquads").catch(() => null);
    if (!sq) throw new Error("That ad squad is not in this ad account.");
    squads = [sq];
    const c = await one(`/campaigns/${sq.campaign_id}`, "campaigns").catch(() => null);
    if (c) campaigns[c.id] = c;
  } else if (campaignId) {
    const c = await one(`/campaigns/${campaignId}`, "campaigns").catch(() => null);
    if (!c) throw new Error("That campaign is not in this ad account.");
    campaigns[c.id] = c;
    squads = (await list(`/campaigns/${campaignId}/adsquads`, "adsquads")).filter((s) => s.status === "ACTIVE");
  } else {
    const all = await list(`/adaccounts/${adAccountId}/campaigns`, "campaigns");
    for (const c of all) campaigns[c.id] = c;
    const active = all.filter((c) => c.status === "ACTIVE");
    if (all.incomplete) notes.push("The account has more campaigns than one check reads, so some active campaigns may be missing here.");
    let read = 0;
    for (const c of active) {
      if (squads.length >= maxSquads || left() < maxSquads + 6) break;
      squads.push(...(await list(`/campaigns/${c.id}/adsquads`, "adsquads", { maxPages: 1 })).filter((s) => s.status === "ACTIVE"));
      read++;
    }
    if (read < active.length) notes.push(`Looked at ${read} of ${active.length} active campaigns. Pass campaign_id to check another one.`);
    if (!active.length) notes.push("No campaign is ACTIVE, so nothing can be delivering.");
  }
  const truncated = squads.length > maxSquads;
  squads = squads.slice(0, maxSquads);

  // Ads are read per ad squad (one request each): an account-wide list is too big on large accounts. A squad whose ads could not be
  // read is NOT called "no ads".
  const adsOf = async (squad) => {
    if (left() <= 1) return { ads: [], verified: false };
    try {
      const data = await get(`/adsquads/${squad.id}/ads`, { query: { limit: 200 } });
      return { ads: (data.ads ?? []).map((r) => r.ad ?? r), verified: true };
    } catch {
      return { ads: [], verified: false };
    }
  };

  const accountIssues = account.status && account.status !== "ACTIVE" ? [{ code: "ACCOUNT_NOT_ACTIVE", blocking: true, detail: `the ad account is ${account.status}` }] : [];
  const out = [];
  for (const squad of squads) {
    const { ads, verified } = await adsOf(squad);
    // First without numbers: if something already blocks it, its recent numbers are not needed (and cost a request each).
    let j = judgeDelivery({ squad, campaign: campaigns[squad.campaign_id], ads: verified ? ads : [{ status: "ACTIVE", review_status: "APPROVED", unverified: true }], now, impressions: null, spend: null });
    if (!verified) j.findings.push({ code: "ADS_NOT_VERIFIED", blocking: false, detail: "the ads of this squad could not be read, so whether it has ads is not confirmed" });
    if (accountIssues.length) {
      j.findings.unshift(...accountIssues);
      j.verdict = "BLOCKED";
    }
    if (j.verdict !== "BLOCKED") {
      if (left() > 0) {
        try {
          const data = await get(`/adsquads/${squad.id}/stats`, { query: { granularity: "TOTAL", start_time: iso(start), end_time: iso(end), fields: "impressions,spend" } });
          const st = data.total_stats?.[0]?.total_stat?.stats ?? {};
          j = { ...j, ...judgeDelivery({ squad, campaign: campaigns[squad.campaign_id], ads: verified ? ads : [{ status: "ACTIVE", review_status: "APPROVED", unverified: true }], now, impressions: Number(st.impressions ?? 0), spend: Number(st.spend ?? 0) / 1e6 }), findings: j.findings };
        } catch (e) {
          j.stats_note = `could not read delivery numbers (${String(e.message).slice(0, 100)})`;
        }
      } else j.stats_note = "delivery numbers were not read for this squad (too many squads in one check); run it for this squad alone or for one campaign";
    } else {
      j.recent_delivery = "not read: it is blocked right now, so recent numbers are not needed";
    }
    out.push({ adsquad_id: squad.id, name: squad.name, campaign: campaigns[squad.campaign_id]?.name ?? squad.campaign_id, daily_budget: squad.daily_budget_micro ? squad.daily_budget_micro / 1e6 : null, ...j });
  }
  const count = (v) => out.filter((r) => r.verdict === v).length;
  return {
    window: { start_time: iso(start), end_time: iso(end), days },
    ad_account_status: account.status ?? null,
    checked: out.length,
    summary: { delivering: count("DELIVERING"), blocked: count("BLOCKED"), no_clear_cause: count("NO_DELIVERY_NO_CLEAR_CAUSE"), unknown: count("UNKNOWN_DELIVERY") },
    requests_used: used,
    ...(truncated ? { note: `Only the first ${maxSquads} active ad squads were checked. Pass adsquad_id or campaign_id to look at others.` } : {}),
    ...(notes.length ? { notes } : {}),
    adsquads: out,
  };
}
