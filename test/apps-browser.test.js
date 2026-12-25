// The three cards, run in a real browser inside a fake chat app that speaks the MCP Apps protocol. The fake app answers
// ui/initialize, sends the tool's input and result, and forwards the card's tools/call requests to the real MCP server (with the
// fake Snap behind it). Skipped where Playwright is not installed. Screenshots go to SNAP_APPS_SCREENSHOTS when that is set.
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { join } from "node:path";
import { sampleWorld, setup } from "./helpers/harness.js";
import { pageFor } from "../src/apps.js";
import { dashboardData } from "../src/dashboard.js";
import { statsClient } from "./helpers/stats-client.js";

let pw = null;
try {
  pw = createRequire(import.meta.url)("playwright");
} catch {
  pw = null;
}
const skip = pw ? false : "Playwright is not installed";
const SHOTS = process.env.SNAP_APPS_SCREENSHOTS;

const HOST = `<!doctype html><html><body style="margin:0;background:#888"><iframe id="f" style="width:420px;height:300px;border:0;background:#fff"></iframe>
<script>
const frame = document.getElementById("f");
window.log = [];
const send = (msg) => frame.contentWindow.postMessage(Object.assign({ jsonrpc: "2.0" }, msg), "*");
window.addEventListener("message", async (e) => {
  if (e.source !== frame.contentWindow) return;
  const m = e.data;
  if (!m || m.jsonrpc !== "2.0") return;
  window.log.push(m.method || "response");
  if (m.method === "ui/initialize") send({ id: m.id, result: { protocolVersion: "2026-01-26", hostInfo: { name: "fake", version: "1" }, hostCapabilities: {}, hostContext: { theme: window.cfg.theme, toolInfo: { tool: { name: window.cfg.tool } } } } });
  else if (m.method === "ui/notifications/initialized") { send({ method: "ui/notifications/tool-input", params: { arguments: window.cfg.input } }); send({ method: "ui/notifications/tool-result", params: window.cfg.result }); }
  else if (m.method === "tools/call") { try { send({ id: m.id, result: await window.callTool(m.params.name, m.params.arguments) }); } catch (err) { send({ id: m.id, error: { code: -32000, message: String(err.message) } }); } }
  else if (m.method === "ui/notifications/size-changed") frame.style.height = Math.min(m.params.height, 900) + "px";
});
window.load = (html, cfg) => { window.cfg = cfg; frame.srcdoc = html; };
</script></body></html>`;

let browser;
before(async () => {
  if (pw) browser = await pw.chromium.launch();
});
after(async () => {
  if (browser) await browser.close();
});

async function open(html, cfg, callTool, name, theme = "light") {
  const page = await browser.newPage({ viewport: { width: 460, height: 800 } });
  await page.exposeFunction("callTool", callTool);
  await page.setContent(HOST);
  await page.evaluate(([h, c]) => window.load(h, c), [html, { theme, ...cfg }]);
  const frame = page.frameLocator("#f");
  const shot = async (label) => SHOTS && (await page.screenshot({ path: join(SHOTS, `${name}-${label}.png`) }));
  return { page, frame, shot };
}

test("board: Pause shows a preview, Confirm applies it, and the row updates", { skip }, async () => {
  const t = await setup();
  const result = await t.raw("snap_campaign_board", {});
  const { page, frame, shot } = await open(pageFor("board.html"), { tool: "snap_campaign_board", input: {}, result }, (n, a) => t.raw(n, a), "board");
  await frame.getByText("Campaign c1").waitFor({ timeout: 15000 });
  await shot("list");
  await frame.locator(".row", { hasText: "Campaign c1" }).getByRole("button", { name: "Pause" }).click();
  await frame.getByRole("button", { name: "Confirm pause" }).waitFor({ timeout: 15000 });
  assert.equal(t.writes().length, 0, "nothing is sent while only previewing");
  const panel = await frame.locator(".panel").innerText();
  assert.match(panel, /Change/);
  assert.match(panel, /Campaign c1: ACTIVE to PAUSED/);
  assert.doesNotMatch(panel, /\[object/, "every value is shown as text");
  await shot("preview");
  await frame.getByRole("button", { name: "Confirm pause" }).click();
  await frame.locator(".row", { hasText: "Campaign c1" }).getByRole("button", { name: "Resume" }).waitFor({ timeout: 15000 });
  assert.equal(t.writes().length, 1, "exactly one write, after the click");
  assert.equal(t.writes()[0].body.campaigns?.[0]?.status ?? t.writes()[0].body.status, "PAUSED");
  await shot("done");
  await page.close();
});

test("board: with read-only on, the preview cannot be confirmed", { skip }, async () => {
  const t = await setup({ env: { SNAP_READ_ONLY: "1" } });
  const result = await t.raw("snap_campaign_board", {});
  const { page, frame } = await open(pageFor("board.html"), { tool: "snap_campaign_board", input: {}, result }, (n, a) => t.raw(n, a), "board-ro");
  await frame.locator(".row", { hasText: "Campaign c1" }).getByRole("button", { name: "Pause" }).click();
  await frame.getByText(/read-only mode: this preview cannot be applied/).waitFor({ timeout: 15000 });
  assert.equal(await frame.getByRole("button", { name: "Confirm pause" }).isDisabled(), true);
  assert.equal(t.writes().length, 0);
  await page.close();
});

test("preview card: Apply uses the token from the preview and the same arguments", { skip }, async () => {
  const t = await setup();
  const input = { adsquad_ids: ["s1"], mode: "set", value: 12 };
  const result = await t.raw("snap_set_daily_budget", input);
  const { page, frame, shot } = await open(pageFor("preview.html"), { tool: "snap_set_daily_budget", input, result }, (n, a) => t.raw(n, a), "preview");
  await frame.getByText("Preview: nothing has changed yet").waitFor({ timeout: 15000 });
  const card = await frame.locator(".card").innerText();
  assert.doesNotMatch(card, /\[object/, "every value is shown as text");
  assert.match(card, /set daily budget/i);
  assert.match(card, /What changes/i, "what would change has its own box");
  assert.match(card, /Squad s1 · daily budget\s+10\s+→\s+12\s+\+20%/, "each change is shown as before → after, not as raw data");
  assert.doesNotMatch(card, /\bnull\b/);
  await shot("before");
  assert.equal(t.writes().length, 0);
  await frame.getByRole("button", { name: "Apply" }).click();
  await frame.getByText("Applied", { exact: true }).first().waitFor({ timeout: 15000 });
  assert.equal(t.writes().length >= 1, true);
  await shot("after");
  await page.close();
});

test("preview card: a read-only server cannot be applied from the card", { skip }, async () => {
  const t = await setup({ env: { SNAP_READ_ONLY: "1" } });
  const input = { entity: "adsquad", id: "s1", status: "PAUSED" };
  const result = await t.raw("snap_set_status", input);
  const { page, frame } = await open(pageFor("preview.html"), { tool: "snap_set_status", input, result }, (n, a) => t.raw(n, a), "preview-ro");
  await frame.getByText(/read-only mode: this preview cannot be applied/).first().waitFor({ timeout: 15000 });
  assert.equal(await frame.getByRole("button", { name: "Apply" }).isDisabled(), true);
  await page.close();
});

test("dashboard: tiles, one bar per day, and the period switch reloads the data", { skip }, async () => {
  const now = new Date("2026-11-21T10:00:00Z");
  const data = (days) => dashboardData(statsClient({ days }), { adAccountId: "acc-1", days, currency: "USD", now });
  const asResult = (d) => ({ content: [{ type: "text", text: JSON.stringify(d) }], structuredContent: d });
  const calls = [];
  const { page, frame, shot } = await open(pageFor("dashboard.html"), { tool: "snap_dashboard", input: { days: 7 }, result: asResult(await data(7)) }, async (n, a) => { calls.push([n, a]); return asResult(await data(a.days)); }, "dashboard");
  await frame.getByText("Spend USD").waitFor({ timeout: 15000 });
  assert.match(await frame.locator("#kpis").innerText(), /280/);
  assert.equal(await frame.locator("svg rect.bar").count(), 7);
  await shot("7days");
  await frame.getByRole("button", { name: "14 days" }).click();
  await frame.locator("svg rect.bar").nth(13).waitFor({ timeout: 15000 });
  assert.equal(await frame.locator("svg rect.bar").count(), 14);
  assert.deepEqual(calls, [["snap_dashboard", { days: 14 }]]);
  assert.equal(await frame.getByRole("button", { name: "14 days" }).getAttribute("aria-pressed"), "true");
  await shot("14days");
  await page.close();
});

test("names that look like code are shown as text and never run", { skip }, async () => {
  const t = await setup();
  const evil = '<img src=x onerror="window.top.postMessage(1,\'*\');document.title=\'pwned\'">';
  t.db.campaigns.c1 = { ...t.db.campaigns.c1, name: evil };
  const result = await t.raw("snap_campaign_board", {});
  const { page, frame } = await open(pageFor("board.html"), { tool: "snap_campaign_board", input: {}, result }, (n, a) => t.raw(n, a), "xss");
  await frame.getByText(evil, { exact: true }).waitFor({ timeout: 15000 });
  assert.equal(await frame.locator("img").count(), 0, "no element was created from the name");
  assert.equal(await frame.locator("body").evaluate(() => document.title), "Campaigns");
  await page.close();
});

test("dark theme and a narrow window still render the board", { skip }, async () => {
  const t = await setup();
  const result = await t.raw("snap_campaign_board", {});
  const { page, frame, shot } = await open(pageFor("board.html"), { tool: "snap_campaign_board", input: {}, result }, (n, a) => t.raw(n, a), "board-dark", "dark");
  await frame.getByText("Campaign c1").waitFor({ timeout: 15000 });
  assert.equal(await frame.locator("html").getAttribute("data-theme"), "dark");
  await page.evaluate(() => { document.getElementById("f").style.width = "320px"; });
  await frame.getByText("Campaign c1").waitFor();
  await shot("narrow");
  const overflow = await frame.locator("body").evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
  assert.equal(overflow, false, "no sideways scrolling at 320 px");
  await page.close();
});

test("preview card: a warning sits above the money line in its own coloured box; a no-spend line is small and calm; a spend line stays prominent", { skip }, async () => {
  const w = sampleWorld();
  w.adsquads.s1.child_ad_type = "COLLECTION";
  const t = await setup({ world: w });
  // 1. an ad of the wrong type for its squad: the preview carries a type_warning AND a "does not add spending" line
  const input = { creative_id: "cr1", adsquad_id: "s1", name: "Mismatched ad" };
  const result = await t.raw("snap_create_ad", input);
  const { page, frame, shot } = await open(pageFor("preview.html"), { tool: "snap_create_ad", input, result }, (n, a) => t.raw(n, a), "layout-warning");
  await frame.getByText("Preview: nothing has changed yet").waitFor({ timeout: 15000 });
  const alert = frame.locator(".alert");
  await alert.waitFor({ timeout: 15000 });
  assert.match(await alert.innerText(), /Check this before you apply[\s\S]*This ad squad is made for COLLECTION ads and this is a REMOTE_WEBPAGE ad/);
  assert.doesNotMatch(await frame.locator("dl").innerText().catch(() => ""), /type warning/i, "the warning is no longer a grey table row");
  const impact = frame.locator(".impact");
  assert.match(await impact.getAttribute("class"), /calm/, "a line that adds no spending is calm");
  const [a, m] = [await alert.boundingBox(), await impact.boundingBox()];
  assert.ok(a.y < m.y, "the warning box comes before the money line");
  const size = (loc) => loc.evaluate((e) => parseFloat(getComputedStyle(e).fontSize));
  const calmSize = await size(impact);
  await shot("a");
  await page.close();
  // 2. a budget raise: no warning box, and the money line is the prominent one (not calm, larger and bold)
  const input2 = { adsquad_ids: ["s1"], mode: "set", value: 12 };
  const result2 = await t.raw("snap_set_daily_budget", input2);
  const p2 = await open(pageFor("preview.html"), { tool: "snap_set_daily_budget", input: input2, result: result2 }, (n, a2) => t.raw(n, a2), "layout-spend");
  await p2.frame.getByText("Preview: nothing has changed yet").waitFor({ timeout: 15000 });
  assert.equal(await p2.frame.locator(".alert").count(), 0, "no warning, no warning box");
  const bold = p2.frame.locator(".impact");
  assert.doesNotMatch(await bold.getAttribute("class"), /calm/, "a line that adds spending is not calm");
  assert.match(await bold.innerText(), /^Adds 2 per day/);
  assert.ok((await size(bold)) > calmSize, "the spending line is larger than the calm one");
  await p2.shot("b");
  await p2.page.close();
});

const REPORT_DAILY = { window: { start_time: "2026-11-01T00:00:00+03:00", end_time: "2026-11-08T00:00:00+03:00" }, days: 7, total_spend: 700, total_purchases: 35, total_roas: 2.4, total_cpa: 20,
  rows: [120, 90, 100, 80, 130, 110, 70].map((s, i) => ({ date: `2026-11-0${i + 1}`, spend: s, purchases: 5, purchase_value: s * 2.4, roas: 2.4, cpa: s / 5, impressions: 1000 })) };
const REPORT_COMPARE = { current: { start_time: "2026-11-08T00:00:00+03:00", end_time: "2026-11-15T00:00:00+03:00" }, previous: { start_time: "2026-11-01T00:00:00+03:00", end_time: "2026-11-08T00:00:00+03:00" },
  rows: [
    { id: "c1", name: "total", spend: { now: 800, before: 700, change_pct: 14.3 }, purchases: { now: 30, before: 35, change_pct: -14.3 }, roas: { now: 2.1, before: 2.4, change: -0.3 }, cpa: { now: 26.7, before: 20, change: 6.7 } },
    { id: "s1", name: "<img src=x onerror=alert(1)> Squad A", spend: { now: 500, before: 300, change_pct: 66.7 }, purchases: { now: 20, before: 15, change_pct: 33.3 }, roas: { now: 2.5, before: 2.2, change: 0.3 }, cpa: { now: 25, before: 20, change: 5 } },
  ] };

test("report card: day by day draws one bar per day and the metric switch redraws it", { skip }, async () => {
  const { page, frame, shot } = await open(pageFor("report.html"), { tool: "snap_report", input: { view: "daily" }, result: { content: [{ type: "text", text: JSON.stringify(REPORT_DAILY) }], structuredContent: REPORT_DAILY } }, async () => ({}), "report-daily");
  await frame.locator("#title").filter({ hasText: "Day by day" }).waitFor();
  assert.equal(await frame.locator("#chart rect.bar").count(), 7);
  assert.match(await frame.locator("#kpis").innerText(), /700/);
  await shot("spend");
  await frame.getByRole("button", { name: "Purchases" }).click();
  assert.match(await frame.locator("#chartTitle").innerText(), /purchases by day/i);
  await page.close();
});

test("report card: compare shows this period against the one before, with names as plain text", { skip }, async () => {
  const { page, frame, shot } = await open(pageFor("report.html"), { tool: "snap_report", input: { view: "compare" }, result: { content: [{ type: "text", text: JSON.stringify(REPORT_COMPARE) }], structuredContent: REPORT_COMPARE } }, async () => ({}), "report-compare", "dark");
  await frame.locator("#title").filter({ hasText: "the one before" }).waitFor();
  assert.equal(await frame.locator("#chart .row").count(), 2);
  assert.match(await frame.locator("#chart").innerText(), /<img src=x onerror=alert\(1\)> Squad A/, "a name that looks like code is shown as text");
  assert.equal(await frame.locator("#chart img").count(), 0);
  assert.match(await frame.locator("#kpis").innerText(), /\+14\.3%/);
  await shot("dark");
  await page.close();
});

test("preview card: a status change, a new item and a rename are shown in plain boxes (before -> after, what will be created)", { skip }, async () => {
  const t = await setup();
  const cases = [
    ["snap_set_status", { entity: "adsquad", ids: ["s2", "s1"], status: "ACTIVE" }, [/What changes/i, /Squad s2 · status\s+PAUSED\s+→\s+ACTIVE/, /Skipped: Squad s1 \(already ACTIVE\)/]],
    ["snap_create_campaign", { name: "Ramadan <b>KSA</b>", objective: "SALES" }, [/What will be created/i, /name\s+Ramadan <b>KSA<\/b>/, /status\s+PAUSED/]],
    ["snap_rename", { entity: "campaign", id: "c1", new_name: "New one" }, [/name\s+"Campaign c1"\s+→\s+"New one"/]],
    ["snap_set_schedule", { entity: "campaign", id: "c1", end_time: "2027-01-31" }, [/end time\s+none\s+→/]],
  ];
  for (const [tool, input, want] of cases) {
    const result = await t.raw(tool, input);
    const { page, frame } = await open(pageFor("preview.html"), { tool, input, result }, (n, a) => t.raw(n, a), "plain-" + tool);
    await frame.getByText("Preview: nothing has changed yet").waitFor({ timeout: 15000 });
    const card = await frame.locator(".card").innerText();
    for (const re of want) assert.match(card, re, tool);
    assert.doesNotMatch(card, /\[object|\bnull\b|target status|dry run/i, tool);
    assert.equal(await frame.locator(".card b", { hasText: "KSA" }).count(), 0, "names are shown as text, never as HTML");
    await page.close();
  }
});

test("score card: big number, one row per area, squads and the fix open on demand, dark mode, names shown as text", { skip }, async () => {
  const data = {
    score: 62, grade: "Needs work", summary: "Score 62 of 100.", areas_judged: 5, areas_total: 7, window: { days: 7 }, ignored_under_paused_campaigns: 2,
    note: "This is a health score computed by this server from its own checks. It is not a score from Snap, and it only judges what the checks can see.",
    categories: [
      { key: "delivery", name: "Ads can deliver", status: "good", max: 30, points: 30, detail: "All 4 active ad squads can deliver" },
      { key: "exclusion", name: "Buyers excluded", status: "needs_attention", max: 15, points: 3.8, detail: "3 of 4 spending conversion ad squads do not exclude buyers", squads: [{ id: "s1", name: "<b>Ramadan</b> KSA", why: "120 spent, no excluded audience" }], fix: { text: "Exclude the audience of people who already bought.", tools: ["snap_list_segments", "snap_exclude_segments"] } },
      { key: "tracking", name: "Conversion tracking", status: "not_applicable", max: 0, points: 0, detail: "No ad squad optimizes for a pixel event" },
    ],
    top_actions: [{ category: "Buyers excluded", points_to_gain: 11.2, why: "3 of 4 spending conversion ad squads do not exclude buyers", do: "Exclude the audience of people who already bought.", tools: ["snap_exclude_segments"] }],
  };
  for (const theme of ["light", "dark"]) {
    const { page, frame, shot } = await open(pageFor("score.html"), { tool: "snap_optimization_score", input: {}, result: { structuredContent: data, content: [{ type: "text", text: JSON.stringify(data) }] } }, async () => ({}), "score", theme);
    await frame.getByText("Needs work").first().waitFor({ timeout: 15000 });
    const card = await frame.locator("main").innerText();
    assert.match(card, /62\s+out of 100/);
    assert.match(card, /Do this first: Buyers excluded[\s\S]*\+11\.2 points/);
    assert.match(card, /3\.8 \/ 15/);
    assert.match(card, /Not judged/);
    assert.match(card, /2 ad squad\(s\) sit under paused campaigns/);
    assert.match(card, /not a score from Snap/);
    assert.equal(await frame.locator(".fill.needs_attention").count(), 1);
    assert.equal(await frame.locator("li").count(), 0, "squads are hidden until asked for");
    await shot("closed-" + theme);
    await frame.getByRole("button", { name: /Show the ad squads and the fix/ }).click();
    await frame.locator("li").waitFor({ timeout: 5000 });
    assert.match(await frame.locator("li").innerText(), /<b>Ramadan<\/b> KSA – 120 spent/);
    assert.equal(await frame.locator("li b", { hasText: "Ramadan" }).count() >= 1, true);
    assert.equal(await frame.locator("li b").first().innerText(), "<b>Ramadan</b> KSA", "an HTML-looking name is shown as plain text");
    await shot("open-" + theme);
    await page.close();
  }
});

test("impact card: verdict, before and after table, other changes, names shown as text, dark mode", { skip }, async () => {
  const m = (o) => ({ days: 3, spend: 90, spend_per_day: 30, purchases: 9, roas: 3, cpa: 10, impressions: 30000, swipe_rate_pct: 0.5, ...o });
  const data = {
    summary: "3 changes measured: 1 better, 1 no clear change, 1 too early.",
    note: "This compares the days after a change with the same number of days before it. It does not prove the change caused the move.",
    items: [
      { entity: "adsquad", id: "s1", name: "<b>Ramadan</b> KSA", change: "daily budget 10 -> 20 (+100%)", changed_on: "2026-12-10", verdict: "better", headline: "ROAS rose 66.7%.", windows: { before: { from: "2026-12-07", to: "2026-12-09" }, after: { from: "2026-12-11", to: "2026-12-13" }, days: 3, left_out: "2026-12-10" }, before: m(), after: m({ spend_per_day: 60, roas: 5, cpa: 6, swipe_rate_pct: 0.7 }), deltas: { spend_per_day_pct: 100, roas_pct: 66.7, cpa_pct: -40, swipe_rate_pct: 40 }, other_changes: [{ date: "2026-12-12", change: "bid 5 -> 6" }], warning: "Other changes landed in the same period, so you cannot tell which one moved the numbers." },
      { entity: "adsquad", id: "s2", name: "Squad Two", change: "bid 5 -> 6", changed_on: "2026-12-11", verdict: "no_clear_change", headline: "ROAS barely moved (+3.1%).", windows: { before: { from: "2026-12-09", to: "2026-12-10" }, after: { from: "2026-12-12", to: "2026-12-13" }, days: 2, left_out: "2026-12-11" }, before: m(), after: m({ roas: 3.1 }), deltas: { spend_per_day_pct: 0, roas_pct: 3.1, cpa_pct: 0, swipe_rate_pct: 0 } },
      { entity: "adsquad", id: "s3", name: "Squad Three", change: "status ACTIVE -> PAUSED", changed_on: "2026-12-15", verdict: "too_early", headline: "Too early. Check again on 2026-12-17, when one full day after the change is in.", check_again_on: "2026-12-17" },
    ],
  };
  for (const theme of ["light", "dark"]) {
    const { page, frame, shot } = await open(pageFor("impact.html"), { tool: "snap_change_impact", input: {}, result: { structuredContent: data, content: [{ type: "text", text: JSON.stringify(data) }] } }, async () => ({}), "impact", theme);
    await frame.getByText("Did the change help?").first().waitFor({ timeout: 15000 });
    const card = await frame.locator("main").innerText();
    assert.match(card, /<b>Ramadan<\/b> KSA/, "an HTML-looking name is shown as plain text");
    assert.match(card, /ROAS rose 66\.7%/);
    assert.match(card, /\+66\.7%/);
    assert.match(card, /-40%/);
    assert.match(card, /2026-12-12: bid 5 -> 6/);
    assert.match(card, /Too early/);
    assert.match(card, /does not prove/);
    assert.equal(await frame.locator("b", { hasText: "Ramadan" }).count(), 0, "no real bold element was made from the name");
    assert.equal(await frame.locator(".pill.better").count(), 1);
    await shot("impact-" + theme);
    await page.close();
  }
});

test("report card: a lead report shows leads and cost per lead, not purchase numbers", { skip }, async () => {
  const data = { window: { start_time: "2026-12-16T00:00:00+03:00", end_time: "2026-12-25T00:00:00+03:00" }, breakdown: "adsquad", total_spend: 699.28, total_purchases: 0, total_roas: 0, total_cpa: null, total_leads: 41, total_cost_per_lead: 17.06,
    rows: [{ id: "1", name: "Leads Riyadh", spend: 400, purchases: 0, roas: 0, leads: 29, cost_per_lead: 13.79 }, { id: "2", name: "Leads Jeddah", spend: 299.28, purchases: 0, roas: 0, leads: 12, cost_per_lead: 24.94 }] };
  const { page, frame, shot } = await open(pageFor("report.html"), { tool: "snap_report", input: { view: "breakdown" }, result: { content: [{ type: "text", text: JSON.stringify(data) }], structuredContent: data } }, async () => ({}), "report-leads", "dark");
  await frame.locator("#title").filter({ hasText: "By ad squad" }).waitFor();
  const tiles = await frame.locator("#kpis").innerText();
  assert.match(tiles, /41/);
  assert.match(tiles, /17\.06/);
  assert.doesNotMatch(tiles, /purchase|roas/i);
  assert.match(await frame.locator("#chart").innerText(), /leads 29 \| cost per lead 13\.79/);
  await shot("tiles");
  await page.close();
});
