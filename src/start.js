// A first-run guide: who is connected, whether changes are allowed, which ad account is active, a quick snapshot of it, and what to say
// next. For a person who has just connected and does not know the tool names. Read-only; returns no secrets and no personal details.
import { publicMe } from "./identity.js";

const EXAMPLES = [
  { say: "How is my account doing this week?", uses: "snap_dashboard" },
  { say: "Show my campaigns.", uses: "snap_campaign_board" },
  { say: "Which active ad squads are not spending, and why?", uses: "snap_delivery_check" },
  { say: "Find the campaign or ad squad with ... in its name.", uses: "snap_find" },
  { say: "Where could I move budget?", uses: "snap_budget_advice" },
  { say: "Is my pixel and conversion tracking healthy?", uses: "snap_pixel_health, snap_capi_status" },
  { say: "Create a paused test campaign called ... and show me the preview first.", uses: "snap_create_campaign (everything created starts paused)" },
  { say: "What changed recently? Undo the last change.", uses: "snap_change_history, snap_undo" },
];

const count = (rows, status) => rows.filter((r) => r.status === status).length;

export async function startHere(client, { cfg, policy, listAdAccounts }) {
  const out = { welcome: "Connected to Snapchat through MCP for Snapchat Ads (unofficial, not made by Snap Inc.)." };
  try {
    out.signed_in = publicMe((await client.request("GET", "/me")).me ?? {});
  } catch (e) {
    return { ...out, connected: false, problem: `Not connected (${String(e.message).slice(0, 120)}).`, next_step: "Ask the person to connect their Snapchat account again (snap_connect, or reconnect the connector)." };
  }
  out.connected = true;
  out.mode = policy.readOnly
    ? "READ-ONLY: nothing can be changed, only looked at and previewed."
    : `CHANGES ALLOWED: every change is previewed first and needs approval, everything created starts PAUSED, and ${policy.limitsOff ? "there is no spending cap: you decide the amounts" : "spending limits apply"}.`;
  if (policy.readOnly && policy.readOnlyHint) out.warning = policy.readOnlyHint;
  out.limits = policy.limitsOff ? { no_spending_cap: true, note: "No spending cap on this connection: you decide the amounts. Everything created is still PAUSED." } : { biggest_daily_budget: policy.maxDailyBudget, biggest_bid: policy.maxBid, daily_budget_added_per_24h: policy.maxAddedDailyBudget24h };
  if (!cfg.account) {
    let accounts = [];
    try {
      accounts = await listAdAccounts(client);
    } catch {
      accounts = [];
    }
    out.ad_account = null;
    out.next_step = accounts.length
      ? "No ad account is chosen yet. Ask the person which one to use, then call snap_connect with ad_account_name (or ad_account_id)."
      : "No ad account is chosen, and this login reaches none. Check that the Snapchat account has access to an ad account.";
    if (accounts.length) out.choose_from = accounts.slice(0, 25).map((a) => ({ name: a.name, currency: a.currency, organization: a.organization }));
    if (accounts.length > 25) out.note = `${accounts.length} ad accounts in total; showing 25. Ask for part of the name.`;
    return out;
  }
  try {
    const a = (await client.request("GET", `/adaccounts/${cfg.account}`)).adaccounts?.[0]?.adaccount ?? {};
    out.ad_account = { id: a.id ?? cfg.account, name: a.name ?? null, currency: a.currency ?? null, status: a.status ?? null };
    if (a.status && a.status !== "ACTIVE") out.warning = `This ad account is ${a.status}; nothing will deliver until that is fixed in Ads Manager.`;
  } catch (e) {
    out.ad_account = { id: cfg.account };
    out.warning = `Could not read the ad account (${String(e.message).slice(0, 100)}).`;
  }
  try {
    const camps = await client.listPaged(`/adaccounts/${cfg.account}/campaigns`, "campaign");
    const squads = await client.listPaged(`/adaccounts/${cfg.account}/adsquads`, "adsquad");
    const c = camps.items.map((x) => x.campaign ?? x);
    const s = squads.items.map((x) => x.adsquad ?? x);
    const campById = Object.fromEntries(c.map((x) => [x.id, x]));
    const underPaused = s.filter((x) => x.status === "ACTIVE" && campById[x.campaign_id] && campById[x.campaign_id].status !== "ACTIVE").length;
    out.snapshot = {
      campaigns: { active: count(c, "ACTIVE"), paused: count(c, "PAUSED"), total: c.length },
      ad_squads: { active: count(s, "ACTIVE"), paused: count(s, "PAUSED"), total: s.length },
    };
    if (underPaused) out.worth_a_look = `${underPaused} ad squad(s) are marked ACTIVE but sit under a paused campaign, so they cannot deliver. snap_delivery_check shows why for each.`;
    if (!camps.complete || !squads.complete) out.note = "The account is large; these counts may be incomplete.";
  } catch (e) {
    out.snapshot_error = `Could not read the campaign counts (${String(e.message).slice(0, 100)}).`;
  }
  out.try_saying = EXAMPLES;
  return out;
}
