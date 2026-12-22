// Changing status, daily budgets and excluded audiences (single and bulk).
// Registered from registerTools() in ../tools.js, in the same order the tools had before the split.
import { activationImpact } from "../activation.js";
import { executeBulkStatus, loadBulkItems, planBulkStatus } from "../bulk.js";
import { planBudget, planExcludeSegments, planLifetimeBudget, planStatus } from "../changes.js";
import { z } from "zod";
import { id } from "./shared.js";

export function registerStatusAndBudget(ctx) {
  const { assertSegments, change, client, entityEnum, history, logFile, policy, write } = ctx;

  // ---------------------------------------------------------------- write tools

  write(
    "snap_set_status",
    {
      description: "Pause (PAUSED) or enable (ACTIVE) a campaign, ad squad or ad. Enabling shows the daily budget that would really start delivering (including the ACTIVE ad squads under a campaign) and is refused above the configured limits. Previews unless confirm=true. Never deletes.",
      shape: { entity: entityEnum, id: id(), status: z.enum(["ACTIVE", "PAUSED"]) },
      destructive: true,
    },
    ({ entity, id: entityId, status }) => change(entity, entityId, (cur) => planStatus(cur, status)),
  );

  write(
    "snap_set_status_bulk",
    {
      description:
        "Enable (ACTIVE) or pause (PAUSED) up to 20 campaigns, ad squads or ads in one go. Previews unless confirm=true: shows each change, skips ones already in that state, warns when a parent is paused, and for ACTIVE shows the daily budget that would really start delivering (refused above the configured limits). Stops at the first failure and reports exactly what changed. Never deletes.",
      shape: { entity: entityEnum, ids: z.array(id()).min(1).max(20), status: z.enum(["ACTIVE", "PAUSED"]) },
      destructive: true,
    },
    async ({ entity, ids, status }) => {
      const items = await loadBulkItems(client, entity, ids);
      const plan = planBulkStatus({ entity, items, status });
      const changing = items.filter(({ obj }) => obj.status !== status).map(({ obj }) => obj);
      const impact = status === "ACTIVE" && changing.length ? await activationImpact(client, entity, changing, policy) : undefined;
      // The planner only sees the items themselves; the real figure comes from what their children would start.
      const summary = { ...plan.summary, ...(impact ? { daily_budget_that_would_start_delivering: impact.daily_budget_that_starts_delivering, activation: impact } : {}) };
      return {
        targets: items.map(({ obj }) => ({ entity, obj })),
        state: { items: items.map(({ obj, parent }) => ({ obj, parent_status: parent?.status ?? null })), impact: impact ?? null },
        addedDailyBudget: impact?.daily_budget_that_starts_delivering ?? 0,
        blocked: plan.toChange.length ? undefined : "Nothing to change: every item is already in that state.",
        preview: { applied: false, dry_run: true, preview: summary, note: "Nothing was changed. Re-run with confirm=true to apply." },
        execute: async () => ({ applied: true, changed: await executeBulkStatus({ client, entity, plan, status, logFile }), skipped: plan.skipped, warnings: plan.warnings }),
      };
    },
  );

  write(
    "snap_set_daily_budget",
    {
      description:
        "Set the daily budget (in account currency, e.g. USD), or the lifetime budget with lifetime_budget, on a campaign or ad squad (give one of the two; a campaign with its own budget keeps it at campaign level). Daily changes are refused above the absolute limit (SNAP_MAX_DAILY_BUDGET), above the allowed increase per step and per 24 hours (default +100%), and below the minimum. Previews unless confirm=true.",
      shape: { entity: z.enum(["campaign", "adsquad"]), id: id(), daily_budget: z.number().positive().optional(), lifetime_budget: z.number().positive().optional().describe("Instead of daily_budget: the total to spend over the whole run, for an item that has a lifetime budget") },
      destructive: true,
    },
    ({ entity, id: entityId, daily_budget, lifetime_budget }) => {
      if ((daily_budget == null) === (lifetime_budget == null)) throw new Error("Give exactly one of daily_budget or lifetime_budget");
      return change(entity, entityId, (cur) => (lifetime_budget != null ? planLifetimeBudget(cur, lifetime_budget) : planBudget(cur, daily_budget, policy, { history })));
    },
  );

  write(
    "snap_exclude_segments",
    {
      description: "Add audience segments (e.g. past buyers) as EXCLUDE targeting on an ad squad, keeping existing targeting. Previews unless confirm=true.",
      shape: { adsquad_id: id(), segment_ids: z.array(id()).min(1) },
      destructive: true,
    },
    async ({ adsquad_id, segment_ids }) => {
      await assertSegments(segment_ids);
      return change("adsquad", adsquad_id, (cur) => planExcludeSegments(cur, segment_ids));
    },
  );
}
