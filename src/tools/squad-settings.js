// Ad squad settings: names, bids, bid strategy, frequency cap, schedule and placement.
// Registered from registerTools() in ../tools.js, in the same order the tools had before the split.
import { BID_STRATEGIES, planBid, planBidStrategy, planRename } from "../changes.js";
import { CAP_UNITS, PLACEMENT_POSITIONS, planAdSchedule, planFrequencyCap, planPlacement } from "../controls.js";
import { z } from "zod";
import { id } from "./shared.js";

export function registerSquadSettings(ctx) {
  const { change, entityEnum, history, policy, write } = ctx;

  write(
    "snap_rename",
    { description: "Rename a campaign, ad squad or ad. Previews unless confirm=true.", shape: { entity: entityEnum, id: id(), new_name: z.string().min(3) }, destructive: true },
    ({ entity, id: entityId, new_name }) => change(entity, entityId, (cur) => planRename(cur, new_name)),
  );

  write(
    "snap_set_bid",
    {
      description: "Set the max bid (account currency) on an ad squad that uses a max bid. Refused above the absolute limit (SNAP_MAX_BID), above +50% per step and per 24 hours (SNAP_MAX_BID_INCREASE_PCT), and on auto-bid squads. Previews unless confirm=true.",
      shape: { adsquad_id: id(), bid: z.number().positive() },
      destructive: true,
    },
    ({ adsquad_id, bid }) => change("adsquad", adsquad_id, (cur) => planBid(cur, bid, policy, { history })),
  );

  write(
    "snap_set_frequency_cap",
    {
      destructive: true,
      description: "Limit how often one person sees an ad squad's ads: at most `count` impressions per `every` HOURS or DAYS (up to 30 days), or clear the cap. A cap lowers repetition (and so frequency), and may lower delivery. Undo works when a cap existed before. Previews unless confirm=true.",
      shape: { adsquad_id: id(), count: z.number().int().min(1).max(100).optional(), every: z.number().int().min(1).max(720).optional(), unit: z.enum(CAP_UNITS).default("DAYS"), clear: z.boolean().default(false) },
    },
    ({ adsquad_id, count, every, unit, clear }) => change("adsquad", adsquad_id, (cur) => planFrequencyCap(cur, { count, every, unit, clear })),
  );

  write(
    "snap_set_ad_schedule",
    {
      destructive: true,
      description: "Choose which hours of which days an ad squad's ads run (hours 0-23 in each viewer's local time), or run every hour. Snap allows this only on LIFETIME-budget ad squads, so it is refused on daily-budget ones. A narrow schedule lowers delivery. Undo works when a schedule existed before. Previews unless confirm=true.",
      shape: {
        adsquad_id: id(),
        schedule: z.partialRecord(z.enum(["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"]), z.array(z.number().int().min(0).max(23)).min(1).max(24)).optional().describe("e.g. {\"friday\": [18,19,20,21], \"saturday\": [18,19,20,21]}"),
        always: z.boolean().default(false).describe("true = every hour of every day"),
      },
    },
    ({ adsquad_id, schedule, always }) => change("adsquad", adsquad_id, (cur) => planAdSchedule(cur, { schedule, always })),
  );

  write(
    "snap_set_bid_strategy",
    {
      description: "Switch an ad squad's bid strategy between max bid, target cost and auto-bid. They are: max bid (LOWEST_COST_WITH_MAX_BID: Snap bids at or below your bid), target cost (TARGET_COST: Snap aims for your average cost per result) and auto-bid (AUTO_BID: no bid, Snap decides; this removes the bid cap, which the preview says). Max bid and target cost need a bid in account currency, which follows the same limits as snap_set_bid; auto-bid takes none. Snap allows each strategy only for some goals, and the tool says which. Previews unless confirm=true.",
      shape: { adsquad_id: id(), strategy: z.enum(BID_STRATEGIES), bid: z.number().positive().optional().describe("Account currency: the max bid, or the target cost. Leave out for AUTO_BID.") },
      destructive: true,
    },
    ({ adsquad_id, strategy, bid }) => change("adsquad", adsquad_id, (cur) => planBidStrategy(cur, { strategy, bid }, policy, { history })),
  );

  write(
    "snap_set_placement",
    {
      destructive: true,
      description: `Choose where on Snapchat an ad squad's ads may appear: automatic (everywhere) or only the positions you pick. Positions: ${PLACEMENT_POSITIONS.join(", ")}. CHAT_FEED must come with INTERSTITIAL_CONTENT or INTERSTITIAL_USER. Fewer placements usually mean less reach and a higher cost. Refused on ad squads that use content inclusion or exclusion lists. Undo works when a placement was set before. Previews unless confirm=true.`,
      shape: { adsquad_id: id(), mode: z.enum(["automatic", "custom"]), positions: z.array(z.enum(PLACEMENT_POSITIONS)).max(7).optional() },
    },
    ({ adsquad_id, mode, positions }) => change("adsquad", adsquad_id, (cur) => planPlacement(cur, { mode, positions })),
  );
}
