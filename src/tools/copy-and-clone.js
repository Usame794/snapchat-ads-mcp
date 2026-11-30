// Copying campaigns, cloning ads, and claiming an ad code.
// Registered from registerTools() in ../tools.js, in the same order the tools had before the split.
import { executeCloneAd, loadTargets, planCloneAd } from "../clone-ad.js";
import { executeCopy, loadSource, planCopy } from "../copy.js";
import { claimAdCode, validateAdCode } from "../influencer.js";
import { z } from "zod";
import { id } from "./shared.js";

export function registerCopyAndClone(ctx) {
  const { account, brandProfile, client, logFile, policy, write } = ctx;

  write(
    "snap_copy_campaign",
    {
      description:
        "Copy a campaign with its ad squads (and optionally ads) into a NEW campaign. Everything is created PAUSED and re-timed to start shortly after enabling. Daily and lifetime budgets are scaled by budget_scale and must stay within the configured limits. Previews unless confirm=true. Review in Ads Manager, then enable with snap_set_status.",
      shape: {
        campaign_id: id(),
        new_name: z.string().min(3),
        include_ads: z.boolean().default(true),
        budget_scale: z.number().positive().max(2).default(1).describe("Multiply every daily and lifetime budget, e.g. 0.5 for half"),
        squad_ids: z.array(id()).optional().describe("Copy only these ad squads of the source campaign"),
        resume_campaign_id: id().optional().describe("Reuse an empty campaign left by a failed copy instead of creating a new one"),
      },
      repeatGuard: true,
    },
    async ({ campaign_id, new_name, include_ads, budget_scale, squad_ids, resume_campaign_id }) => {
      const src = await loadSource(client, campaign_id, { includeAds: include_ads, squadIds: squad_ids });
      if (src.campaign.name === new_name.trim()) throw new Error("new_name must differ from the source campaign name");
      const plan = planCopy({ ...src, newName: new_name, includeAds: include_ads, budgetScale: budget_scale, env: policy });
      const targets = [{ entity: "campaign", obj: src.campaign }];
      let resume = null;
      if (resume_campaign_id) {
        resume = await client.getEntity("campaign", resume_campaign_id);
        if (resume.status !== "PAUSED") throw new Error("resume_campaign_id must be a PAUSED campaign left by a failed copy");
        targets.push({ entity: "campaign", obj: resume });
      }
      // Ad squads already in the campaign being filled are reused as they are, whatever their status or budget (matched by name).
      // Show them, so the person sees what is already there before confirming.
      const alreadyThere = resume ? (await client.listChildren("campaign", resume.id, "adsquad")).map((s) => ({ id: s.id, name: s.name, status: s.status, daily_budget: s.daily_budget_micro != null ? s.daily_budget_micro / 1e6 : null })) : [];
      return {
        targets,
        state: { campaign: src.campaign, squads: src.squads, ads: src.adsBySquad, resume, alreadyThere },
        preview: { applied: false, dry_run: true, source: src.campaign.name, would_create: plan.summary, ...(resume ? { already_in_the_target_campaign: alreadyThere, reuse_note: "Ad squads already in the target campaign are reused as they are (matched by name), with their current status and budget. Only what is missing is created." } : {}), note: "Nothing was created. Re-run with confirm=true to create it (all PAUSED)." },
        execute: async () => ({ applied: true, created: await executeCopy({ client, plan, sourceCampaignId: campaign_id, resumeCampaignId: resume_campaign_id, logFile }), note: "Everything is PAUSED. Review in Ads Manager, then enable the campaign, ad squads and ads." }),
      };
    },
  );

  write(
    "snap_clone_ad",
    {
      description: "Clone an existing ad (same creative) into other ad squads. New ads are created PAUSED. Skips squads that already have an ad with that creative. Previews unless confirm=true.",
      shape: { ad_id: id(), target_adsquad_ids: z.array(id()).min(1).max(20), new_name: z.string().optional().describe("Name for the new ads; defaults to the source ad name") },
    },
    async ({ ad_id, target_adsquad_ids, new_name }) => {
      const sourceAd = await client.getEntity("ad", ad_id);
      const targetSquads = await loadTargets(client, target_adsquad_ids);
      const sourceSquad = await client.getEntity("adsquad", sourceAd.ad_squad_id);
      const plan = planCloneAd({ sourceAd, targets: targetSquads, newName: new_name, sourceSquad });
      return {
        targets: [{ entity: "ad", obj: sourceAd }, ...targetSquads.map((t) => ({ entity: "adsquad", obj: t.squad }))],
        state: { sourceAd, targets: targetSquads },
        blocked: plan.toCreate.length ? undefined : `Nothing to create: every target was skipped. ${JSON.stringify(plan.skipped)}`,
        preview: { applied: false, dry_run: true, would_create: plan.summary, note: "Nothing was created. Re-run with confirm=true (new ads are PAUSED)." },
        execute: async () => ({ applied: true, created: await executeCloneAd({ client, plan, sourceAdId: ad_id, logFile }), skipped: plan.skipped, note: "New ads are PAUSED. Review in Ads Manager, then enable with snap_set_status." }),
      };
    },
  );

  write(
    "snap_claim_ad_code",
    {
      destructive: true,
      description: "Claim a creator's ad code (adcode_<uuid>) into the ad account. ONE-WAY: the code is single-use and cannot be unclaimed. Previews (format check only, nothing sent) unless confirm=true.",
      shape: { ad_code: z.string(), profile_id: id().optional().describe("Brand profile id; defaults to SNAP_BRAND_PROFILE_ID") },
      repeatGuard: true,
    },
    async ({ ad_code, profile_id }) => {
      const code = validateAdCode(ad_code);
      const profileId = await brandProfile(profile_id);
      const adAccountId = account();
      return {
        preview: { applied: false, dry_run: true, ad_code_format: "valid", brand_profile_id: profileId, warning: "Claiming uses up the creator's single-use code. Nothing was sent. Re-run with confirm=true." },
        execute: async () => ({ applied: true, media_id: await claimAdCode(client, { adAccountId, adCode: code, profileId }), next: "Poll with snap_get_media until media_status is READY, then snap_create_creative." }),
      };
    },
  );
}
