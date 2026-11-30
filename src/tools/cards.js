// Interactive cards (dashboard, campaign board, change history, setup check) and the card pages.
// Registered from registerTools() in ../tools.js, in the same order the tools had before the split.
import { registerApps } from "../apps.js";
import { boardData, cachedDashboard, dashboardData } from "../dashboard.js";
import { changeHistory, setupCheck } from "../interactive.js";
import { z } from "zod";

export function registerCards(ctx) {
  const { account, cfg, client, dashboardCache, env, logFile, off, policy, read, server } = ctx;
  // ---- Interactive cards. Both tools only read; the cards they show change things only through snap_set_status, with its preview
  // and approval. Without card support the same answer arrives as text and data.
  read(
    "snap_dashboard",
    {
      description: "Account dashboard (read-only): spend, ROAS, purchases, cost per purchase and swipe rate for the last 1 to 30 days, spend by day, and this month's pacing. Shows an interactive card with a 7, 14 or 30 day switch in apps that support cards; the same numbers come back as data otherwise. Not for one campaign's detail: use snap_report.",
      shape: { days: z.number().int().min(1).max(30).default(7) },
    },
    async ({ days }) => {
      const adAccountId = account();
      const offset = await off();
      // Kept for 2 minutes per account and period (DASHBOARD_CACHE_SECONDS, 0 = off); see cachedDashboard.
      const seconds = env.DASHBOARD_CACHE_SECONDS === undefined || env.DASHBOARD_CACHE_SECONDS === "" ? 120 : Number(env.DASHBOARD_CACHE_SECONDS);
      return cachedDashboard(dashboardCache, JSON.stringify([adAccountId, days, offset, policy.currency]), Number.isFinite(seconds) ? seconds : 120, () => dashboardData(client, { adAccountId, offset, days, currency: policy.currency }));
    },
  );

  read(
    "snap_campaign_board",
    {
      description: "Campaign board (read-only): every campaign with its status, last 7 days of spend and ROAS, and the daily budgets of its active ad squads. Shows an interactive card with Pause and Resume buttons in apps that support cards (each button still previews and asks you to confirm); the same list comes back as data otherwise. Not for ad squads or ads: use snap_list_adsquads or snap_list_ads.",
      shape: {
        level: z.enum(["campaigns", "adsquads"]).default("campaigns").describe("campaigns, or adsquads (with daily budgets and -20%/+20% buttons in the card)"),
        days: z.number().int().min(1).max(30).default(7).describe("Spend and ROAS over the last N full days"),
        status: z.enum(["ACTIVE", "PAUSED"]).optional(),
        limit: z.number().int().min(1).max(100).default(30),
      },
    },
    async ({ level, days, status, limit }) => boardData(client, { adAccountId: account(), offset: await off(), level, days, status, limit, currency: policy.currency }),
  );

  read(
    "snap_change_history",
    {
      description: "What changed (read-only): the changes made through this server, newest first, with before and after values and, for each one that can be reverted, its undo_position for snap_undo. Shows an interactive card with filters and Undo buttons (each Undo previews and asks you to confirm) in apps that support cards. For raw audit records use snap_change_log.",
      shape: {
        kind: z.enum(["budget", "bid", "status", "targeting", "schedule", "rename", "create", "delete", "undo", "other"]).optional().describe("Only this kind of change"),
        limit: z.number().int().min(1).max(100).default(30),
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    ({ kind, limit }) => changeHistory(logFile, { kind, limit }),
  );

  read(
    "snap_setup_check",
    {
      description: "Is everything set up? (read-only) A checklist: Snapchat login, the ad account (name, status, currency), pixel, brand profile, main country, change log, and whether you are asked before every change, plus the money limits in use and how to fix anything missing. Shows an interactive card in apps that support cards. Returns no secrets.",
      shape: {},
    },
    () => setupCheck(client, { cfg, policy, logFile }),
  );

  registerApps(server);
}
