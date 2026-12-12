// Bulk edits, influencer batches, creative cloning, undo, pixel audiences and customer lists.
// Registered from registerTools() in ../tools.js, in the same order the tools had before the split.
import { activationImpact, scheduleOpensDelivery } from "../activation.js";
import { digest } from "../approval.js";
import { executeBulkEdit, plans, prepareBulkEdit } from "../bulk-edit.js";
import { logChange, planUndo, undoableEntries } from "../changes.js";
import { createWithAutoStrip, planCloneCreative } from "../creative-tools.js";
import { buildCustomerSegment, identifiersFromCsvText, identifiersFromValues, readIdentifiers, updateSegmentUsers, uploadCustomerList } from "../customer-list.js";
import { checkBatch, runBatch } from "../influencer-batch.js";
import { buildCreative } from "../influencer.js";
import { assertFileAllowed } from "../media-dir.js";
import { downloadCsvText } from "../media-url.js";
import { PIXEL_EVENTS, buildPixelAudience } from "../readers.js";
import { z } from "zod";
import { id } from "./shared.js";

export function registerBulkAndAudiences(ctx) {
  const { account, assertPixel, assertSegments, brandProfile, cfg, change, client, entityEnum, fileState, history, hosted, logFile, policy, write } = ctx;

  // Bulk edits of up to 20 items share one shape.
  const idsField = z.array(id()).min(1).max(20);
  const bulk = async (entity, ids, buildPlan) => {
    const prepared = await prepareBulkEdit({ client, entity, ids, buildPlan });
    // Budget increases across all items, plus anything a schedule edit would let start, count as one amount.
    const raise = prepared.will.reduce((n, i) => n + (typeof i.patch?.daily_budget_micro === "number" && i.patch.daily_budget_micro > (i.current.daily_budget_micro ?? 0) ? (i.patch.daily_budget_micro - (i.current.daily_budget_micro ?? 0)) / 1e6 : 0), 0);
    const opening = prepared.will.filter((i) => i.patch && ("start_time" in i.patch || "end_time" in i.patch) && scheduleOpensDelivery(i.current, i.patch));
    const impact = opening.length ? await activationImpact(client, entity, opening.map((i) => ({ ...i.current, ...i.patch })), policy) : undefined;
    return {
      targets: prepared.items.map((i) => ({ entity, obj: i.current })),
      state: { items: prepared.items.map((i) => i.current), impact: impact ?? null },
      addedDailyBudget: raise + (impact?.daily_budget_that_starts_delivering ?? 0),
      blocked: prepared.will.length ? undefined : `Nothing to change. ${JSON.stringify(prepared.skipped)}`,
      preview: { ...prepared.preview, ...(impact ? { activation: { reason: "These schedule changes let ACTIVE items deliver sooner, so they are checked like enabling them.", ...impact } } : {}) },
      execute: () => executeBulkEdit({ client, entity, prepared, buildPlan, logFile }),
    };
  };

  write(
    "snap_bulk_exclude_segments",
    { description: "Add the same buyer-exclusion audiences to up to 20 ad squads. Per-item preview (skips squads that already exclude them); stops at the first failure. Previews unless confirm=true.", shape: { adsquad_ids: idsField, segment_ids: z.array(id()).min(1) }, destructive: true },
    async ({ adsquad_ids, segment_ids }) => {
      await assertSegments(segment_ids);
      return bulk("adsquad", adsquad_ids, plans.exclude(segment_ids));
    },
  );

  write(
    "snap_bulk_set_budget",
    {
      description: "Change the daily budget of up to 20 ad squads at once: mode 'set' (same value for all) or 'scale' (multiply each, e.g. 0.5 = half). Every item keeps the single-item guards (absolute limit, max +100% per step and per 24 hours, minimum budget). Previews unless confirm=true.",
      shape: { adsquad_ids: idsField, mode: z.enum(["set", "scale"]), value: z.number().positive() },
      destructive: true,
    },
    ({ adsquad_ids, mode, value }) => bulk("adsquad", adsquad_ids, mode === "set" ? plans.budgetSet(value, policy, { history }) : plans.budgetScale(value, policy, { history })),
  );

  write(
    "snap_bulk_set_schedule",
    { description: "Set start/end time on up to 20 campaigns or ad squads. Changes that let ACTIVE items deliver sooner are checked and limited like enabling them. Previews unless confirm=true.", shape: { entity: z.enum(["campaign", "adsquad"]), ids: idsField, start_time: z.string().optional(), end_time: z.string().optional() }, destructive: true },
    ({ entity, ids, start_time, end_time }) => bulk(entity, ids, plans.schedule({ startTime: start_time, endTime: end_time })),
  );

  write(
    "snap_bulk_rename",
    { description: "Find-and-replace inside the names of up to 20 campaigns, ad squads or ads. Previews unless confirm=true.", shape: { entity: entityEnum, ids: idsField, find: z.string().min(1), replace: z.string().default("") }, destructive: true },
    ({ entity, ids, find, replace }) => bulk(entity, ids, plans.rename(find, replace)),
  );

  write(
    "snap_influencer_batch",
    {
      description:
        "Influencer flow for up to 10 ad codes into one ad squad: for each, claim, wait for media, create creative, create a PAUSED ad. Expired codes are skipped and reported, others continue. Stops if a claimed code ends up incomplete. Claiming is one-way. Previews (format check only) unless confirm=true.",
      shape: {
        adsquad_id: id(),
        items: z.array(z.object({ ad_code: z.string(), name: z.string().describe("e.g. 'Paid - handle - SKU'"), ref: z.string().optional().describe("Your own reference, e.g. a request id from your own tracker") }).strict()).min(1).max(10),
        headline: z.string(),
        url: z.string(),
        call_to_action: z.string().default("SHOP_NOW"),
        profile_id: id().optional(),
      },
      repeatGuard: true,
    },
    async ({ adsquad_id, items, headline, url, call_to_action, profile_id }) => {
      const checked = checkBatch(items);
      const profileId = await brandProfile(profile_id);
      const adAccountId = account();
      const squad = await client.getEntity("adsquad", adsquad_id);
      buildCreative({ adAccountId, profileId, mediaId: "preview", name: "preview", headline, callToAction: call_to_action, url });
      return {
        targets: [{ entity: "adsquad", obj: squad }],
        state: { squad },
        preview: { applied: false, dry_run: true, in_adsquad: { name: squad.name, status: squad.status }, codes: checked.length, names: checked.map((c) => c.name), warning: "Each successful claim uses up that creator's single-use code. Nothing was sent. Re-run with confirm=true.", note: "Expired codes cost nothing: they are skipped." },
        execute: () => runBatch({ client, adAccountId, profileId, adSquadId: adsquad_id, headline, callToAction: call_to_action, url, items, logFile }),
      };
    },
  );

  write(
    "snap_clone_creative",
    {
      description: "Duplicate a creative with a new name and optionally a new headline, link or call to action (same media). Creatives have no status, so nothing delivers until you attach one to an ad. Previews unless confirm=true.",
      shape: { creative_id: id(), name: z.string().min(3), headline: z.string().optional(), url: z.string().optional(), call_to_action: z.string().optional() },
      repeatGuard: true,
    },
    async ({ creative_id, name, headline, url, call_to_action }) => {
      const source = await client.getEntity("creative", creative_id);
      const plan = planCloneCreative(source, { name, headline, url, callToAction: call_to_action });
      const adAccountId = account();
      return {
        targets: [{ entity: "creative", obj: source }],
        state: { source },
        preview: { applied: false, dry_run: true, would_create: plan.summary, note: "Nothing created. Re-run with confirm=true." },
        execute: async () => {
          const { created, stripped } = await createWithAutoStrip(client, "creative", { ...plan.obj, ad_account_id: adAccountId });
          return { applied: true, creative_id: created.id, name: created.name, fields_snap_would_not_accept: stripped };
        },
      };
    },
  );

  write(
    "snap_undo",
    {
      description: "Revert one of the changes this server applied (budget, bid, status, targeting, schedule, rename) using the change log. An undo is checked like any other change: raising a budget or bid back up stays within the configured limits, and re-enabling shows and limits what would start delivering. Refuses if the field was changed again since, unless force=true. Not for creates, claims or copies. Previews unless confirm=true.",
      shape: { n_from_last: z.number().int().min(1).max(50).default(1).describe("1 = the most recent undoable change"), force: z.boolean().default(false) },
      destructive: true,
    },
    async ({ n_from_last, force }) => {
      const list = undoableEntries(logFile);
      const entry = list[list.length - n_from_last];
      if (!entry) throw new Error("No undoable change found at that position");
      if (!["campaign", "adsquad", "ad"].includes(entry.entity)) throw new Error("That log entry cannot be undone");
      const reverting = { at: entry.at, name: entry.name, change: entry.change };
      const p = await change(entry.entity, entry.id, (cur) => planUndo(entry, cur, { force, env: policy, history }), { logExtra: { undoes: entry.at }, extraPreview: { reverting } });
      // The approval is tied to this exact log entry, so a newer change cannot shift which one gets undone.
      return { ...p, state: { ...p.state, entry_at: entry.at } };
    },
  );

  write(
    "snap_create_pixel_audience",
    {
      description: "Create an audience of people who fired pixel events (e.g. ADD_CART or VIEW_CONTENT) within N days. Audience only, nothing is delivered. Pixel defaults to SNAP_PIXEL_ID. Previews unless confirm=true.",
      shape: { name: z.string().min(3), events: z.array(z.enum(PIXEL_EVENTS)).min(1), retention_days: z.number().int().min(1).max(180).default(30), pixel_id: id().optional() },
      repeatGuard: true,
    },
    async ({ name, events, retention_days, pixel_id }) => {
      await assertPixel(pixel_id);
      const obj = buildPixelAudience({ adAccountId: account(), pixelId: pixel_id ?? cfg.pixel, name, events, retentionDays: retention_days });
      return {
        preview: { applied: false, dry_run: true, would_create: { name: obj.name, events, retention_days, pixel_id: obj.pixel_id }, note: "Nothing created. Re-run with confirm=true." },
        execute: async () => {
          const created = await client.createEntity("segment", obj);
          return { applied: true, segment_id: created.id, name: created.name };
        },
      };
    },
  );

  const COUNTRY_CODE = z.string().regex(/^[1-9]\d{0,3}$/, "digits only, e.g. 1, 44 or 966").optional().describe("Country code (digits, no +) for local numbers; defaults to SNAP_DEFAULT_PHONE_CODE. Without one, local numbers are counted as invalid.");
  write(
    "snap_upload_customer_list",
    hosted
      ? {
          description:
            "Create a customer-list audience from emails or phone numbers. Give them as `values` (a list; up to 5000) or as `csv_url` (a public https link to a CSV with a header row, up to 20 MB). They are normalised and SHA-256 hashed in memory; only hashes go to Snapchat, and the raw values are never stored, logged or shown. Previews (counts only) unless confirm=true. Local phone numbers need default_country_code, otherwise they are counted as invalid.",
          shape: {
            values: z.array(z.string().max(200)).max(5000).optional().describe("Emails or phone numbers, one per item (up to 5000). For more, use csv_url."),
            csv_url: z.string().max(2000).optional().describe("Public https link to a .csv with a header row"),
            kind: z.enum(["email", "phone"]),
            name: z.string().min(3).describe("Audience name"),
            column: z.string().optional().describe("With csv_url: header of the column to use; found automatically when omitted"),
            default_country_code: COUNTRY_CODE,
          },
          repeatGuard: true,
        }
      : {
          description:
            "Create a customer-list audience from a local CSV of emails or phone numbers. Values are normalised and SHA-256 hashed on this machine; only hashes are uploaded and no raw value is ever shown or logged. Previews (counts only) unless confirm=true. Local phone numbers get default_country_code (or SNAP_DEFAULT_PHONE_CODE); without either they are counted as invalid.",
          shape: {
            file_path: z.string().describe("Absolute path to a .csv with a header row"),
            kind: z.enum(["email", "phone"]),
            name: z.string().min(3).describe("Audience name"),
            column: z.string().optional().describe("Header of the column to use; found automatically when omitted"),
            default_country_code: COUNTRY_CODE,
          },
          repeatGuard: true,
        },
    async ({ file_path, values, csv_url, kind, name, column, default_country_code }) => {
      const cc = default_country_code ?? policy.defaultPhoneCode ?? undefined;
      let data;
      let source;
      if (hosted) {
        if ((values?.length ? 1 : 0) + (csv_url ? 1 : 0) !== 1) throw new Error("Give either values (a list) or csv_url (a link to a CSV), not both and not neither.");
        data = csv_url ? identifiersFromCsvText(await downloadCsvText(csv_url), { kind, column, defaultCountryCode: cc }) : identifiersFromValues(values, { kind, defaultCountryCode: cc });
        // What the approval is bound to: the hashed content, so a list that changes between preview and confirm is refused.
        source = { content: digest([...data.hashes].sort()) };
      } else {
        assertFileAllowed(file_path, policy.mediaDir);
        data = readIdentifiers(file_path, { kind, column, defaultCountryCode: cc });
        source = { file: fileState(file_path) };
      }
      const summary = { column_used: data.column, rows: data.rows, valid_unique: data.valid, invalid_skipped: data.invalid, duplicates_removed: data.duplicates };
      if (!data.valid) throw new Error(`No valid ${kind} values found. ${JSON.stringify(summary)}`);
      const adAccountId = account();
      return {
        state: { ...source, summary },
        preview: { applied: false, dry_run: true, would_upload: summary, audience_name: name, note: "Only SHA-256 hashes would be sent. Nothing was created. Re-run with confirm=true." },
        execute: async () => {
          const segment = await client.createEntity("segment", buildCustomerSegment({ adAccountId, name, description: hosted ? "Customer list uploaded through the hosted connector (hashed)" : undefined }));
          const sent = await uploadCustomerList({ client, segmentId: segment.id, hashes: data.hashes, kind, logFile });
          return { applied: true, segment_id: segment.id, uploaded: sent, ...summary, note: "Snap needs a while to match the list before it shows a size." };
        },
      };
    },
  );

  write(
    "snap_update_audience_users",
    hosted
      ? {
          description:
            "Add people to, or remove people from, a customer-list audience that already exists (see snap_list_segments), using emails or phone numbers. Give them as `values` (a list; up to 5000) or as `csv_url` (a public https link to a CSV with a header row, up to 20 MB). They are normalised and SHA-256 hashed in memory; only hashes go to Snapchat, and the raw values are never stored, logged or shown. Previews (counts only) unless confirm=true. Removing is not undone by snap_undo: add the same people again to reverse it. Local phone numbers need default_country_code, otherwise they are counted as invalid.",
          shape: {
            segment_id: id().describe("The existing customer-list audience (from snap_list_segments)"),
            action: z.enum(["add", "remove"]).describe("add = put these people into the audience; remove = take them out"),
            values: z.array(z.string().max(200)).max(5000).optional().describe("Emails or phone numbers, one per item (up to 5000). For more, use csv_url."),
            csv_url: z.string().max(2000).optional().describe("Public https link to a .csv with a header row"),
            kind: z.enum(["email", "phone"]),
            column: z.string().optional().describe("With csv_url: header of the column to use; found automatically when omitted"),
            default_country_code: COUNTRY_CODE,
          },
          destructive: true,
          repeatGuard: true,
        }
      : {
          description:
            "Add people to, or remove people from, a customer-list audience that already exists (see snap_list_segments), using a local CSV of emails or phone numbers, or a short list of `values`. Values are normalised and SHA-256 hashed on this machine; only hashes are sent and no raw value is ever shown or logged. Previews (counts only) unless confirm=true. Removing is not undone by snap_undo: add the same people again to reverse it. Local phone numbers get default_country_code (or SNAP_DEFAULT_PHONE_CODE); without either they are counted as invalid.",
          shape: {
            segment_id: id().describe("The existing customer-list audience (from snap_list_segments)"),
            action: z.enum(["add", "remove"]).describe("add = put these people into the audience; remove = take them out"),
            file_path: z.string().optional().describe("Absolute path to a .csv with a header row"),
            values: z.array(z.string().max(200)).max(5000).optional().describe("Emails or phone numbers, one per item (up to 5000), instead of a file"),
            kind: z.enum(["email", "phone"]),
            column: z.string().optional().describe("Header of the column to use; found automatically when omitted"),
            default_country_code: COUNTRY_CODE,
          },
          destructive: true,
          repeatGuard: true,
        },
    async ({ segment_id, action, file_path, values, csv_url, kind, column, default_country_code }) => {
      const cc = default_country_code ?? policy.defaultPhoneCode ?? undefined;
      const given = (values?.length ? 1 : 0) + (csv_url ? 1 : 0) + (file_path ? 1 : 0);
      if (given !== 1) throw new Error(hosted ? "Give either values (a list) or csv_url (a link to a CSV), not both and not neither." : "Give either file_path (a CSV) or values (a list), not both and not neither.");
      await assertSegments([segment_id]);
      let data;
      let source;
      if (file_path) {
        assertFileAllowed(file_path, policy.mediaDir);
        data = readIdentifiers(file_path, { kind, column, defaultCountryCode: cc });
        source = { file: fileState(file_path) };
      } else {
        data = csv_url ? identifiersFromCsvText(await downloadCsvText(csv_url), { kind, column, defaultCountryCode: cc }) : identifiersFromValues(values, { kind, defaultCountryCode: cc });
        // What the approval is bound to: the hashed content, so a list that changes between preview and confirm is refused.
        source = { content: digest([...data.hashes].sort()) };
      }
      const summary = { column_used: data.column, rows: data.rows, valid_unique: data.valid, invalid_skipped: data.invalid, duplicates_removed: data.duplicates };
      if (!data.valid) throw new Error(`No valid ${kind} values found. ${JSON.stringify(summary)}`);
      const verb = action === "add" ? "add" : "remove";
      return {
        state: { ...source, summary, segment_id, action },
        preview: { applied: false, dry_run: true, [`would_${verb}`]: summary, segment_id, note: `Only SHA-256 hashes would be sent. Nothing was changed. Re-run with confirm=true.` },
        execute: async () => {
          const sent = await updateSegmentUsers({ client, segmentId: segment_id, hashes: data.hashes, kind, action, logFile });
          return { applied: true, segment_id, action, [action === "add" ? "added" : "removed"]: sent, ...summary, note: "Snap needs a while to re-match the list before the audience size changes." };
        },
      };
    },
  );

  write(
    "snap_update_audience",
    {
      description: "Edit an existing audience (see snap_list_segments): change its name, description and/or how long people stay in it (retention_days). Only the fields you give are changed. Nothing is delivered and the people in the audience are not touched (for that, see snap_update_audience_users). Previews the before and after unless confirm=true.",
      shape: {
        segment_id: id().describe("The audience to edit (from snap_list_segments)"),
        name: z.string().min(3).max(375).optional().describe("New audience name"),
        description: z.string().max(1000).optional().describe("New description"),
        retention_days: z.number().int().min(1).max(9999).optional().describe("How many days people stay in the audience (1-9999)"),
      },
      repeatGuard: true,
    },
    async ({ segment_id, name, description, retention_days }) => {
      const patch = {};
      if (name !== undefined) patch.name = name.trim();
      if (description !== undefined) patch.description = description;
      if (retention_days !== undefined) patch.retention_in_days = retention_days;
      if (!Object.keys(patch).length) throw new Error("Give at least one of name, description or retention_days.");
      if (patch.name !== undefined && patch.name.length < 3) throw new Error("name must be at least 3 characters");
      await assertSegments([segment_id]);
      const cur = await client.getEntity("segment", segment_id);
      const before = Object.fromEntries(Object.keys(patch).map((k) => [k, cur[k] ?? null]));
      const changed = Object.keys(patch).filter((k) => patch[k] !== (cur[k] ?? null));
      if (!changed.length) throw new Error("Nothing to change: the audience already has those values.");
      return {
        state: { segment_id, before },
        preview: { applied: false, dry_run: true, segment_id, name: cur.name, would_change: Object.fromEntries(changed.map((k) => [k, { from: before[k], to: patch[k] }])), note: "Nothing was changed. Re-run with confirm=true." },
        execute: async () => {
          await client.updateEntity("segment", { ...cur, ad_account_id: cur.ad_account_id ?? account(), ...patch });
          logChange({ entity: "audience", id: segment_id, name: patch.name ?? cur.name, change: `edited ${changed.join(", ")}`, before, after: Object.fromEntries(changed.map((k) => [k, patch[k]])) }, logFile);
          return { applied: true, segment_id, changed };
        },
      };
    },
  );
}
