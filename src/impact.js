// Change impact (read-only): for a change made to a campaign, ad squad or ad, how did the numbers move in the days after it,
// against the same number of days before it? The change day itself is left out (it is half old, half new).
// It is a before/after comparison, not proof: other changes, the weekday, the season and Snap's own learning move the numbers too,
// so every answer lists the other changes it found in the same period and says so.
// Changes come from this server's change log, or from the person ("I changed X on day Y") since Ads Manager edits are not in the log.
import { readLog } from "./changes.js";
import { localClock } from "./insights.js";
import { localDate, totalsOf } from "./report.js";

const BASE = { campaign: "campaigns", adsquad: "adsquads", ad: "ads" };
const FIELDS = ["impressions", "spend", "swipes", "conversion_purchases", "conversion_purchases_value"].join(",");
const YMD = /^\d{4}-\d{2}-\d{2}$/;
const LABEL = { status: "status", daily_budget_micro: "daily budget", lifetime_budget_micro: "lifetime budget", bid_micro: "bid", bid_strategy: "bid strategy", targeting: "targeting", placement_v2: "placement", cap_and_exclusion_config: "frequency cap", ad_scheduling_config: "ad schedule", start_time: "schedule", end_time: "schedule" };
const MIN_PURCHASES = 5; // across both windows, before ROAS is judged
const MIN_IMPRESSIONS = 1000; // in each window, before the swipe rate is judged
const MOVE_PCT = 15; // a move smaller than this is called "no clear change"

const r1 = (n) => Math.round(n * 10) / 10;
const r2 = (n) => Math.round(n * 100) / 100;
export const addDays = (ymd, k) => new Date(Date.parse(`${ymd}T00:00:00Z`) + k * 86_400_000).toISOString().slice(0, 10);
const daysBetween = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
const pct = (before, after) => (before ? r1(((after - before) / Math.abs(before)) * 100) : null);

function metrics(stats, n) {
  const t = totalsOf(stats);
  return {
    days: n,
    spend: t.total_spend,
    spend_per_day: r2(t.total_spend / n),
    purchases: t.total_purchases,
    roas: t.total_roas,
    cpa: t.total_cpa,
    impressions: t.total_impressions,
    swipe_rate_pct: t.total_swipe_rate_pct,
  };
}

// Pure: what the two windows say. `paused` is true when the change itself switched the item off.
export function judgeImpact(before, after, { paused = false } = {}) {
  const deltas = {
    spend_per_day_pct: pct(before.spend_per_day, after.spend_per_day),
    roas_pct: pct(before.roas, after.roas),
    cpa_pct: pct(before.cpa, after.cpa),
    swipe_rate_pct: pct(before.swipe_rate_pct, after.swipe_rate_pct),
  };
  const out = (verdict, headline, basis = null) => ({ verdict, headline, basis, deltas });
  if (paused) return out("paused", `Paused: spend went from ${before.spend_per_day} a day to ${after.spend_per_day} a day.`);
  if (!before.spend && !after.spend) return out("no_data", "Neither period had any spend, so there is nothing to compare.");
  if (!before.spend) return out("no_before_data", "It did not spend before the change, so there is nothing to compare it with. The numbers after are shown below.");
  if (!after.spend) return out("stopped", `It stopped spending after the change (it spent ${before.spend_per_day} a day before). Check that it is ACTIVE and delivering.`);
  const judge = (change, what, goodWhenUp) => {
    if (Math.abs(change) < MOVE_PCT) return out("no_clear_change", `${what} barely moved (${change > 0 ? "+" : ""}${change}%).`, what);
    const good = goodWhenUp ? change > 0 : change < 0;
    return out(good ? "better" : "worse", `${what} ${change > 0 ? "rose" : "fell"} ${Math.abs(change)}%.`, what);
  };
  if (before.purchases + after.purchases >= MIN_PURCHASES && before.purchases > 0 && after.purchases > 0 && deltas.roas_pct !== null) return judge(deltas.roas_pct, "ROAS", true);
  if (before.impressions >= MIN_IMPRESSIONS && after.impressions >= MIN_IMPRESSIONS && deltas.swipe_rate_pct !== null) return judge(deltas.swipe_rate_pct, "Swipe rate", true);
  return out("not_enough_data", "Too few purchases and views in these days to say if it helped. Wait a few more days or use a longer window.");
}

// Changes from the log that can move performance (not a rename, not an upload), newest first.
function loggedChanges(logFile, id) {
  const all = readLog(5000, logFile).filter((e) => e && e.change && e.kind !== "audit" && !e.warning && BASE[e.entity] && e.id);
  const own = all.filter((e) => (!id || e.id === id) && Object.keys(e.patch ?? {}).some((f) => f !== "name"));
  return { all, list: own.slice().reverse() };
}

async function oneImpact(client, subject, { offset, today, days, others }) {
  const { entity, id, name, changeDate, change, fields, paused } = subject;
  const head = { entity, id, name: name ?? null, change, changed_on: changeDate };
  const available = daysBetween(changeDate, today) - 1; // full days after the change day, before today
  const n = Math.min(days, available);
  if (n < 1) return { ...head, verdict: "too_early", headline: `Too early. Check again on ${addDays(changeDate, 2)}, when one full day after the change is in.`, check_again_on: addDays(changeDate, 2) };
  const beforeStart = addDays(changeDate, -n);
  const afterStart = addDays(changeDate, 1);
  const afterEnd = addDays(afterStart, n);
  const data = await client.request("GET", `/${BASE[entity]}/${id}/stats`, {
    query: { granularity: "DAY", start_time: `${beforeStart}T00:00:00${offset}`, end_time: `${afterEnd}T00:00:00${offset}`, fields: FIELDS, omit_empty: true },
  });
  const series = data.timeseries_stats?.[0]?.timeseries_stat?.timeseries ?? [];
  const day = (r) => localDate(r.start_time, `${beforeStart}T00:00:00${offset}`);
  const inRange = (r, from, to) => day(r) >= from && day(r) < to;
  const before = metrics(series.filter((r) => inRange(r, beforeStart, changeDate)).map((r) => r.stats), n);
  const after = metrics(series.filter((r) => inRange(r, afterStart, afterEnd)).map((r) => r.stats), n);
  const verdict = judgeImpact(before, after, { paused });
  const confounders = others
    .filter((e) => e.id === id && e.change !== change && (e.at ?? "") !== subject.at)
    .map((e) => ({ at: e.at, date: localDate(e.at, `${beforeStart}T00:00:00${offset}`), change: e.change }))
    .filter((e) => e.date >= beforeStart && e.date < afterEnd && e.date !== changeDate);
  return {
    ...head,
    ...(fields?.length ? { fields } : {}),
    ...verdict,
    windows: { before: { from: beforeStart, to: addDays(changeDate, -1) }, after: { from: afterStart, to: addDays(afterEnd, -1) }, days: n, left_out: changeDate },
    before,
    after,
    ...(confounders.length ? { other_changes: confounders.slice(0, 5), warning: "Other changes landed in the same period, so you cannot tell which one moved the numbers." } : {}),
  };
}

export async function changeImpact(client, { logFile, offset, now = new Date(), id = null, entity = "adsquad", changed_on = null, what = null, days = 3, limit = 4 }) {
  if (changed_on && !YMD.test(changed_on)) throw new Error("changed_on must be a date like 2026-12-10");
  if (changed_on && !id) throw new Error("changed_on needs the id of the campaign, ad squad or ad you changed");
  if (!BASE[entity]) throw new Error("entity must be campaign, adsquad or ad");
  const today = localClock(now, offset).today;
  if (changed_on && changed_on >= today) throw new Error(`changed_on must be before today (${today}); one full day has to pass after a change`);
  const { all, list } = loggedChanges(logFile, id);

  let subjects;
  if (changed_on) {
    let name = null;
    try {
      name = (await client.getEntity(entity, id))?.name ?? null;
    } catch {
      /* the name is only a label */
    }
    subjects = [{ entity, id, name, changeDate: changed_on, change: what ?? "change you told me about", at: changed_on, fields: [], paused: false }];
  } else {
    subjects = list.slice(0, limit).map((e) => {
      const fields = Object.keys(e.patch ?? {});
      return { entity: e.entity, id: e.id, name: e.name, changeDate: localDate(e.at, `${today}T00:00:00${offset}`), change: e.change, at: e.at, fields: [...new Set(fields.map((f) => LABEL[f] ?? f))], paused: e.patch?.status === "PAUSED" };
    });
  }
  if (!subjects.length) {
    return { summary: id ? "No logged change for that id. If you changed it in Ads Manager, tell me the date (changed_on)." : "No changes made through this server yet, so there is nothing to measure. If you changed something in Ads Manager, give me its id and the date (id, changed_on).", items: [], note: NOTE };
  }
  const items = [];
  for (const s of subjects) items.push(await oneImpact(client, s, { offset, today, days, others: all }));
  const count = (v) => items.filter((i) => i.verdict === v).length;
  const bits = [["better", "better"], ["worse", "worse"], ["no_clear_change", "no clear change"], ["not_enough_data", "not enough data"], ["too_early", "too early"]].map(([k, t]) => [count(k), t]).filter(([c]) => c);
  return {
    summary: `${items.length} change${items.length === 1 ? "" : "s"} measured: ${bits.map(([c, t]) => `${c} ${t}`).join(", ") || "see below"}.`,
    items,
    note: NOTE,
  };
}

const NOTE = "This compares the days after a change with the same number of days before it (the change day is left out). It does not prove the change caused the move: other changes, the weekday, the season and Snap's learning also matter. Changes made in Ads Manager are not in the log; tell me the id and the date.";
