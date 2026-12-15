// An optimization score for the ad account, 0 to 100 (read-only). It is this server's own health summary, built from checks that
// already exist (delivery, tracking, buyer exclusion, frequency, ROAS, ad variety, swipe rate). It is NOT a score from Snap.
// Each category says how many points it holds, how many were lost, which ad squads cost them, and the tool that fixes it.
// A category that does not apply to the account (for example ROAS on an account with no purchase goals) is left out, and the
// others are scaled so the total is still out of 100.
import { hasBuyerExclusion, judgeDelivery, pixelHealth } from "./audit.js";
import { shiftIso } from "./fatigue.js";
import { localClock } from "./insights.js";
import { collectBreakdown, summarizeRow } from "./report.js";

const r1 = (n) => Math.round(n * 10) / 10;
const DEFAULTS = { minRoas: 3, maxFrequency: 5, minSwipeRatePct: 0.15, minSpend: 50 };

// weight = points the category is worth before scaling (they add up to 100 when every category applies)
export const CATEGORIES = [
  { key: "delivery", name: "Ads can deliver", weight: 25 },
  { key: "tracking", name: "Conversion tracking", weight: 15 },
  { key: "efficiency", name: "Return on spend (ROAS)", weight: 20 },
  { key: "exclusion", name: "Buyers excluded", weight: 10 },
  { key: "frequency", name: "Frequency under control", weight: 10 },
  { key: "variety", name: "More than one ad per squad", weight: 10 },
  { key: "engagement", name: "Ads get swipes", weight: 10 },
];

export const gradeOf = (score) => (score >= 90 ? "Excellent" : score >= 75 ? "Good" : score >= 50 ? "Needs work" : "Poor");
const goalOf = (s) => String(s.optimization_goal ?? "");
const isConversionGoal = (s) => /^(PIXEL_|APP_)/.test(goalOf(s));
const names = (list, max = 5) => list.slice(0, max).map((x) => ({ id: x.id, name: x.name, ...(x.why ? { why: x.why } : {}) }));

// Pure: the same inputs always give the same score. `pixelP1` is the number of top-priority pixel issues, or null when it could not be read.
export function scoreAccount({ campaigns, squads, ads, rows, pixelP1 = null, pixelChecked = null, thresholds = {}, now = new Date() }) {
  const th = { ...DEFAULTS, ...thresholds };
  const campaignOf = Object.fromEntries(campaigns.map((c) => [c.id, c]));
  const adsOf = {};
  for (const a of ads) (adsOf[a.ad_squad_id] ??= []).push(a);
  const rowOf = Object.fromEntries(rows.map((r) => [r.id, r]));
  // A squad left ACTIVE under a paused campaign is how people switch a campaign off, so it is not counted against the score.
  const activeAll = squads.filter((s) => s.status === "ACTIVE");
  const active = activeAll.filter((s) => campaignOf[s.campaign_id]?.status === "ACTIVE");
  const underPaused = activeAll.length - active.length;
  if (!active.length) return { score: null, grade: null, summary: "No ACTIVE ad squad sits under an ACTIVE campaign, so there is nothing to score yet.", categories: [], top_actions: [], ...(underPaused ? { ignored_under_paused_campaigns: underPaused } : {}) };

  const verdicts = active.map((s) => {
    const d = judgeDelivery({ squad: s, campaign: campaignOf[s.campaign_id], ads: adsOf[s.id] ?? [], now, impressions: null, spend: null });
    const blocking = d.findings.filter((f) => f.blocking);
    return { squad: s, blocking };
  });
  const blocked = verdicts.filter((v) => v.blocking.length);
  const live = verdicts.filter((v) => !v.blocking.length).map((v) => v.squad);
  const spending = live.filter((s) => (rowOf[s.id]?.spend ?? 0) > 0);

  const cats = {};
  const put = (key, share, detail, items, fix, extra = {}) => (cats[key] = { applicable: share !== null, share, detail, items: items ?? [], fix, ...extra });

  // 1. delivery: share of ACTIVE squads that nothing blocks
  put("delivery", (active.length - blocked.length) / active.length,
    (blocked.length ? `${blocked.length} of ${active.length} active ad squads cannot deliver` : `All ${active.length} active ad squads can deliver`) + (underPaused ? ` (${underPaused} more sit under paused campaigns and are not counted)` : ""),
    blocked.map((v) => ({ id: v.squad.id, name: v.squad.name, why: v.blocking.map((f) => f.detail).join("; ").slice(0, 200) })),
    { text: "See why each one is blocked, fix the cause, then turn it on again.", tools: ["snap_delivery_check", "snap_review_issues"] });

  // 2. tracking: the pixel behind pixel-goal squads has no top-priority issues. (A pixel-goal squad with no pixel at all cannot deliver,
  // so it already costs points under "Ads can deliver" and is not counted twice.)
  const pixelSquads = live.filter((s) => /^PIXEL_/.test(goalOf(s)));
  if (!pixelSquads.length) put("tracking", null, "No ad squad optimizes for a pixel event", [], null);
  else if (pixelP1 === null) put("tracking", null, "The pixel's quality could not be read, so tracking is not judged", [], null);
  else {
    const share = pixelP1 === 0 ? 1 : Math.max(0, 1 - pixelP1 / 5);
    put("tracking", share, pixelP1 ? `${pixelP1} top-priority issue(s) on pixel ${pixelChecked ?? ""}`.trim() : `No top-priority issues on the pixel behind ${pixelSquads.length} pixel-goal ad squads`, [],
      { text: "Fix the pixel's top-priority issues, so Snap gets clean purchase signals to optimize on.", tools: ["snap_pixel_health", "snap_capi_status"] });
  }

  // 3. efficiency: spend-weighted credit by ROAS on squads that buy
  const buyers = spending.filter((s) => goalOf(s) === "PIXEL_PURCHASE" || (rowOf[s.id]?.purchases ?? 0) > 0);
  if (!buyers.length) put("efficiency", null, "No spending ad squad is aimed at purchases", [], null);
  else {
    const credit = (roas) => (roas === null || roas === undefined ? 0 : roas >= th.minRoas ? 1 : roas >= 1 ? 0.4 + (0.6 * (roas - 1)) / Math.max(th.minRoas - 1, 0.01) : roas * 0.4);
    let total = 0;
    let earned = 0;
    const weak = [];
    for (const s of buyers) {
      const r = rowOf[s.id];
      total += r.spend;
      earned += r.spend * credit(r.roas);
      if ((r.roas ?? 0) < th.minRoas) weak.push({ id: s.id, name: s.name, spend: r.spend, why: `ROAS ${r.roas ?? 0} on ${r.spend} spent (target ${th.minRoas})` });
    }
    weak.sort((a, b) => b.spend - a.spend);
    const share = total ? earned / total : 1;
    put("efficiency", share, weak.length ? `${weak.length} of ${buyers.length} purchase ad squads are under ROAS ${th.minRoas}` : `All ${buyers.length} purchase ad squads are at ROAS ${th.minRoas} or better`, weak.map(({ spend, ...x }) => x),
      { text: "Move budget from the weakest squads to the strongest, or pause the ones that spend without purchases.", tools: ["snap_budget_advice", "snap_set_daily_budget", "snap_set_status"] });
  }

  // 4. buyer exclusion: spending conversion-goal squads that exclude buyers (or retarget by product audience)
  const exclSquads = spending.filter(isConversionGoal);
  if (!exclSquads.length) put("exclusion", null, "No spending ad squad is aimed at a conversion", [], null);
  else {
    const missing = exclSquads.filter((s) => !hasBuyerExclusion(s));
    put("exclusion", (exclSquads.length - missing.length) / exclSquads.length,
      missing.length ? `${missing.length} of ${exclSquads.length} spending conversion ad squads do not exclude buyers` : `All ${exclSquads.length} spending conversion ad squads exclude buyers`,
      missing.map((s) => ({ id: s.id, name: s.name, why: `${rowOf[s.id].spend} spent, no excluded audience` })),
      { text: "Exclude the audience of people who already bought, so ads do not pay to reach them again.", tools: ["snap_list_segments", "snap_exclude_segments"] });
  }

  // 5. frequency
  const freq = spending.filter((s) => rowOf[s.id].frequency !== null);
  if (!freq.length) put("frequency", null, "No frequency figures for this period", [], null);
  else {
    const high = freq.filter((s) => rowOf[s.id].frequency >= th.maxFrequency);
    put("frequency", (freq.length - high.length) / freq.length,
      high.length ? `${high.length} of ${freq.length} ad squads show the same person ${th.maxFrequency}+ times` : `All ${freq.length} ad squads are under frequency ${th.maxFrequency}`,
      high.map((s) => ({ id: s.id, name: s.name, why: `frequency ${rowOf[s.id].frequency}` })),
      { text: "Cap how often one person sees the ads, widen the audience or add fresh creative.", tools: ["snap_set_frequency_cap", "snap_set_targeting", "snap_creative_fatigue"] });
  }

  // 6. ad variety: at least two active, approved ads per live squad
  if (!live.length) put("variety", null, "No ad squad can deliver", [], null);
  else {
    const ok = (s) => (adsOf[s.id] ?? []).filter((a) => a.status === "ACTIVE" && (!a.review_status || a.review_status === "APPROVED")).length >= 2;
    const single = live.filter((s) => !ok(s));
    put("variety", (live.length - single.length) / live.length,
      single.length ? `${single.length} of ${live.length} ad squads run fewer than 2 active approved ads, so nothing is being tested` : `All ${live.length} ad squads run 2 or more active approved ads`,
      single.map((s) => ({ id: s.id, name: s.name, why: `${(adsOf[s.id] ?? []).filter((a) => a.status === "ACTIVE").length} active ad(s)` })),
      { text: "Add a second version of the ad (a new hook or image) so Snap can test which one works.", tools: ["snap_clone_ad", "snap_create_ad"] });
  }

  // 7. engagement: swipe rate on squads with enough spend to judge
  const judged = spending.filter((s) => rowOf[s.id].spend >= th.minSpend && rowOf[s.id].swipe_rate_pct !== null);
  if (!judged.length) put("engagement", null, `No ad squad has spent ${th.minSpend} yet, so swipe rate is not judged`, [], null);
  else {
    const low = judged.filter((s) => rowOf[s.id].swipe_rate_pct < th.minSwipeRatePct);
    put("engagement", (judged.length - low.length) / judged.length,
      low.length ? `${low.length} of ${judged.length} ad squads are under a ${th.minSwipeRatePct}% swipe rate` : `All ${judged.length} judged ad squads get swipes at ${th.minSwipeRatePct}% or better`,
      low.map((s) => ({ id: s.id, name: s.name, why: `swipe rate ${rowOf[s.id].swipe_rate_pct}%` })),
      { text: "Compare the ads, drop the weak ones and refresh tired creative.", tools: ["snap_creative_compare", "snap_creative_fatigue"] });
  }

  const applicable = CATEGORIES.filter((c) => cats[c.key].applicable);
  const sum = applicable.reduce((n, c) => n + c.weight, 0);
  const categories = CATEGORIES.map((c) => {
    const x = cats[c.key];
    if (!x.applicable) return { key: c.key, name: c.name, status: "not_applicable", max: 0, points: 0, detail: x.detail };
    const max = (c.weight / sum) * 100;
    const points = max * x.share;
    return { key: c.key, name: c.name, status: x.share >= 0.9 ? "good" : x.share >= 0.6 ? "ok" : "needs_attention", max: r1(max), points: r1(points), detail: x.detail, ...(x.items.length ? { squads: names(x.items), ...(x.items.length > 5 ? { more_squads: x.items.length - 5 } : {}) } : {}), ...(x.share < 1 && x.fix ? { fix: x.fix } : {}) };
  });
  const total = applicable.reduce((n, c) => n + (c.weight / sum) * 100 * cats[c.key].share, 0);
  const score = Math.round(total);
  const top = categories
    .filter((c) => c.status !== "not_applicable" && c.max - c.points >= 0.5 && c.fix)
    .map((c) => ({ category: c.name, points_to_gain: r1(c.max - c.points), why: c.detail, do: c.fix.text, tools: c.fix.tools }))
    .sort((a, b) => b.points_to_gain - a.points_to_gain)
    .slice(0, 3);
  const judgedNote = applicable.length < 4 ? ` Judged on ${applicable.length} of ${CATEGORIES.length} areas; the rest do not apply yet, so treat it as rough.` : "";
  return {
    score,
    grade: gradeOf(score),
    summary: (top.length ? `Score ${score} of 100 (${gradeOf(score)}). The biggest gain: ${top[0].category.toLowerCase()}, up to ${top[0].points_to_gain} points.` : `Score ${score} of 100 (${gradeOf(score)}). Nothing to fix in the checks below.`) + judgedNote,
    areas_judged: applicable.length,
    areas_total: CATEGORIES.length,
    ...(underPaused ? { ignored_under_paused_campaigns: underPaused } : {}),
    categories,
    top_actions: top,
  };
}

// Reads what the score needs in a handful of requests (the hosted plan allows about 50 per call): the campaigns, ad squads and ads
// of the account, one stats call split by ad squad, and the pixel the pixel-goal squads use most.
export async function optimizationScore(client, { adAccountId, offset = "+00:00", days = 7, thresholds = {}, now = new Date() }) {
  if (!Number.isInteger(days) || days < 1 || days > 30) throw new Error("days must be a whole number from 1 to 30");
  const end = localClock(now, offset).todayStart;
  const start = shiftIso(end, -days * 86_400_000);
  const warnings = [];
  const list = async (path, entity, query = {}) => {
    const r = await client.listPaged(path, entity, { maxPages: 3, query });
    if (!r.complete) warnings.push(`Not every ${entity} was read (${r.reason}); the score covers the ones that were.`);
    return r.items;
  };
  const campaigns = await list(`/adaccounts/${adAccountId}/campaigns`, "campaign", { limit: 1000 });
  const squads = await list(`/adaccounts/${adAccountId}/adsquads`, "adsquad");
  const ads = await list(`/adaccounts/${adAccountId}/ads`, "ad");
  const stats = await collectBreakdown(client, `/adaccounts/${adAccountId}/stats`, { granularity: "TOTAL", breakdown: "adsquad", start_time: start, end_time: end, fields: "impressions,spend,swipes,conversion_purchases,conversion_purchases_value,frequency", omit_empty: true }, "adsquad");
  if (stats.incomplete) warnings.push("Snap returned more pages of numbers than were read; spend figures are a lower bound.");
  const nameOf = Object.fromEntries(squads.map((s) => [s.id, s.name]));
  const rows = stats.map((r) => summarizeRow(nameOf[r.id] ?? r.id, r.id, r.stats));

  // The pixel most pixel-goal squads use; its top-priority issues feed the tracking category.
  let pixelP1 = null;
  let pixelChecked = null;
  const counts = {};
  for (const s of squads) if (s.status === "ACTIVE" && /^PIXEL_/.test(String(s.optimization_goal ?? "")) && s.pixel_id) counts[s.pixel_id] = (counts[s.pixel_id] ?? 0) + 1;
  const topPixel = Object.entries(counts).sort((a, b) => b[1] - a[1])[0]?.[0];
  if (topPixel) {
    try {
      pixelP1 = (await pixelHealth(client, topPixel)).top_priority_issues.length;
      pixelChecked = topPixel;
    } catch (e) {
      warnings.push(`Pixel quality could not be read (${String(e.message).slice(0, 100)}).`);
    }
  }
  const result = scoreAccount({ campaigns, squads, ads, rows, pixelP1, pixelChecked, thresholds, now });
  return {
    ...result,
    window: { start_time: start, end_time: end, days, utc_offset: offset },
    note: "This is a health score computed by this server from its own checks. It is not a score from Snap, and it only judges what the checks can see.",
    ...(warnings.length ? { warnings } : {}),
  };
}
