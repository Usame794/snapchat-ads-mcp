// The shared setup every tool file uses: the safety settings, the approval store, the account and time zone lookups, and the read() and
// write() helpers that register a tool with its preview, approval and audit steps. createContext() builds it once; each file in
// src/tools/ then registers its own tools from it. The tool list is identical to the one before the split (same tools, same order).
import { ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { activationImpact, scheduleOpensDelivery } from "../activation.js";
import { ApprovalStore, digest, fingerprintOf, stabilizeState } from "../approval.js";
import { APP_TOOLS, APP_URIS, uiMeta } from "../apps.js";
import { addedDailyBudgetInWindow, auditIntent, auditResult, redact, windowStartMicro } from "../audit-log.js";
import { budgetWarning } from "../budget-warning.js";
import { LOG_FILE, executeChange, prepareChange, previewOf } from "../changes.js";
import { shiftIso } from "../fatigue.js";
import { Ownership } from "../ownership.js";
import { loadPolicy } from "../policy.js";
import { resolveProfile } from "../profiles.js";
import { listPixels, listSegments } from "../readers.js";
import { SWIPE_WINDOWS, VIEW_WINDOWS } from "../report.js";
import { PARAM_DOCS, TOOL_HINTS } from "../tool-docs.js";
import { toolTitle } from "../tool-titles.js";
import { isCompact, toolAllowed } from "../toolsets.js";
import { offsetFor } from "../tz.js";
import { currentZone, offsetAtMidnight, runWithZone, useZone } from "../zone.js";
import { randomInt } from "node:crypto";
import { statSync } from "node:fs";
import { z } from "zod";
import { TWO_STEP, asResult, fail, setMaxResponseChars, text } from "./shared.js";

export function createContext(server, client, env, { approvals: injectedApprovals, externalApproval = null, hosted = false, dashboardCache = new Map() } = {}) {
  // Safety settings are parsed once, here. Invalid settings throw, so the server does not start with a limit switched off.
  const policy = loadPolicy(env);
  // SNAP_TOOLSETS hides whole groups of tools (see toolsets.js). Prompts and settings are not affected.
  const registerTool = server.registerTool.bind(server);
  // The tool list is sent to the AI at the start of every conversation, so every character costs tokens. Before it goes out, drop parts
  // that tell the AI nothing it needs: the "$schema" line on each schema, the id pattern (ids are still checked when a tool is
  // called) and "execution": {"taskSupport": "forbidden"}, which is the default. Validation of tool calls is unchanged.
  const raw = server.server;
  if (raw && !raw.__slimToolList) {
    raw.__slimToolList = true;
    const setHandler = raw.setRequestHandler.bind(raw);
    raw.setRequestHandler = (schema, handler) => setHandler(schema, schema === ListToolsRequestSchema ? async (...a) => slimToolList(await handler(...a)) : handler);
  }
  // Every tool gets the same documentation pass: parameters without a description get one from tool-docs.js, and tools whose
  // description has no "use this / not that" pointer get one. Nothing about what a tool does changes.
  // Compact mode (the "lite" tool set, or SNAP_COMPACT=1, which the hosted version uses): the first sentence of each description and
  // short parameter descriptions, so the tool list costs the AI far fewer tokens. What a tool does does not change.
  const compact = isCompact(policy.toolsets) || env.SNAP_COMPACT === "1";
  const firstSentence = (text, max) => {
    const t = String(text ?? "").replace(/\s+/g, " ").trim();
    // A sentence ends at . ! or ? followed by a space or the end, but not at "e.g." "i.e." or "vs." (they never end a sentence here).
    let one = t;
    for (const m of t.matchAll(/[.!?](?=\s|$)/g)) {
      if (/(\be\.g|\bi\.e|\bvs)\.$/i.test(t.slice(0, m.index + 1))) continue;
      one = t.slice(0, m.index + 1);
      break;
    }
    return one.length > max ? `${one.slice(0, max - 1).trimEnd()}…` : one;
  };
  const documented = (name, config) => {
    const next = { ...config };
    if (!next.title && !next.annotations?.title) next.title = toolTitle(name);
    const hint = TOOL_HINTS[name];
    if (compact && next.description) next.description = firstSentence(next.description, 220);
    if (hint && next.description && !next.description.includes(hint)) next.description = `${next.description} ${hint}`;
    // Cards (MCP Apps): the dashboard and board tools show their own card; every tool that previews a change shows the preview card.
    const card = APP_TOOLS[name] ?? (next.inputSchema?.shape?.confirm ? APP_URIS.preview : null);
    if (card) next._meta = { ...(next._meta ?? {}), ...uiMeta(card) };
    const shape = next.inputSchema?.shape;
    if (shape) {
      const filled = {};
      for (const [key, schema] of Object.entries(shape)) {
        let f = !schema.description && PARAM_DOCS[key] ? schema.describe(PARAM_DOCS[key]) : schema;
        if (compact && f.description) f = f.describe(firstSentence(f.description, 110));
        filled[key] = f;
      }
      next.inputSchema = z.object(filled).strict();
    }
    return next;
  };
  // A plain date (YYYY-MM-DD) is accepted wherever Snap needs a time on the hour, in SNAP_REPORT_UTC_OFFSET. A start date means the
  // beginning of that day. An end date means the end of that day (the beginning of the next), so "end on the 30th" includes the 30th.
  const START_KEYS = ["start_time", "current_start", "previous_start"];
  const END_KEYS = ["end_time", "current_end", "previous_end"];
  const PLAIN_DATE = /^\d{4}-\d{2}-\d{2}$/;
  const dayOffset = (ymd, fallback) => { const [y, m, d] = ymd.split("-").map(Number); return offsetAtMidnight(currentZone(), y, m, d) ?? fallback; };
  const withDates = (handler, readCache = false) => (args, ...more) => runWithZone(async () => {
    let next = args;
    const hasPlain = [...START_KEYS, ...END_KEYS].some((k) => typeof next?.[k] === "string" && PLAIN_DATE.test(next[k]));
    const o = hasPlain ? await off() : null;
    for (const k of START_KEYS) if (typeof next?.[k] === "string" && PLAIN_DATE.test(next[k])) next = { ...next, [k]: `${next[k]}T00:00:00${dayOffset(next[k], o)}` };
    for (const k of END_KEYS) if (typeof next?.[k] === "string" && PLAIN_DATE.test(next[k])) next = { ...next, [k]: shiftIso(`${next[k]}T00:00:00${dayOffset(next[k], o)}`, 86_400_000) };
    return handler(next, ...more);
  }, more[0]?.signal ?? null, { readCache });
  const LIST_OUTPUT = z.object({
    items: z.array(z.record(z.string(), z.unknown())),
    returned: z.number().optional(),
    total_matching: z.number().optional(),
    offset: z.number().optional(),
    has_more: z.boolean().optional(),
    next_offset: z.number().nullable().optional(),
    notes: z.array(z.string()).optional(),
  });
  const registerFinal = (name, config, handler, ...rest) => {
    if (!toolAllowed(policy.toolsets, name)) return undefined;
    const doc = documented(name, config);
    if (name.startsWith("snap_list_")) doc.outputSchema = LIST_OUTPUT;
    return registerTool(name, doc, typeof handler === "function" ? withDates(handler, doc.annotations?.readOnlyHint === true) : handler, ...rest);
  };

  // ---- Merged tools. Pairs and families of tools that did the same job (one item / many items; several report views) are offered
  // as ONE tool. The original tools keep doing the work: they are captured here and called by the merged tool, so every guard,
  // preview and approval is unchanged. The old names are hidden unless SNAP_LEGACY_TOOLS=1, and then work as deprecated aliases.
  const byIds = (a) => (a.ids !== undefined ? "many" : "one");
  const byAdsquadIds = (a) => (a.adsquad_ids !== undefined ? "many" : "one");
  const MERGES = [
    { name: "snap_set_status", variants: { one: "snap_set_status", many: "snap_set_status_bulk" }, pick: byIds, many: "ids" },
    { name: "snap_rename", variants: { one: "snap_rename", many: "snap_bulk_rename" }, pick: byIds, many: "ids" },
    { name: "snap_set_schedule", variants: { one: "snap_set_schedule", many: "snap_bulk_set_schedule" }, pick: byIds, many: "ids" },
    { name: "snap_exclude_segments", variants: { one: "snap_exclude_segments", many: "snap_bulk_exclude_segments" }, pick: byAdsquadIds, many: "adsquad_ids" },
    { name: "snap_set_daily_budget", variants: { one: "snap_set_daily_budget", many: "snap_bulk_set_budget" }, pick: byAdsquadIds, many: "adsquad_ids" },
    { name: "snap_report", selector: "view", variants: { table: "snap_report", daily: "snap_report_daily", hourly: "snap_report_hourly", compare: "snap_report_compare", audience: "snap_report_audience" } },
  ];
  const captured = new Map();
  const MERGED_NAMES = new Set(MERGES.flatMap((m) => Object.values(m.variants)));
  server.registerTool = (name, config, handler, ...rest) => (MERGED_NAMES.has(name) ? void captured.set(name, { config, handler }) : registerFinal(name, config, handler, ...rest));

  const unwrap = (s) => {
    while (s?.def?.innerType) s = s.def.innerType;
    return s;
  };
  const enumOptions = (s) => {
    const base = unwrap(s);
    return Array.isArray(base?.options) ? base.options : null;
  };
  // One input shape that accepts everything any variant accepts. The chosen variant then checks the arguments with its own
  // schema, so its required fields, limits and defaults are enforced exactly as before.
  const unionShape = (merge, parts) => {
    const shapes = parts.map((p) => p.config.inputSchema.shape);
    const keys = [...new Set(shapes.flatMap((s) => Object.keys(s)))];
    const out = {};
    for (const k of keys) {
      const present = shapes.filter((s) => k in s);
      if (k === "confirm" || k === "approval_token") {
        out[k] = present[0][k];
        continue;
      }
      const options = present.map((s) => enumOptions(s[k]));
      out[k] = (options.every(Boolean) ? z.enum([...new Set(options.flat())]) : unwrap(present[0][k])).optional();
      const described = present.map((s) => s[k].description).find(Boolean);
      if (described) out[k] = out[k].describe(described);
    }
    if (merge.selector) out[merge.selector] = z.enum(Object.keys(merge.variants)).default(Object.keys(merge.variants)[0]).describe(`Which report: ${Object.keys(merge.variants).join(", ")}.`);
    return out;
  };
  const strip = (s) => String(s ?? "").replace(TWO_STEP, "").trim();
  const mergedDescription = (merge, parts) => {
    if (merge.selector) return `${merge.selector === "view" ? "Performance reports (read-only). Choose a view:" : ""} ${parts.map(([key, p]) => `view=${key}: ${strip(p.config.description)}`).join(" ")}`.trim();
    const [one, many] = parts.map(([, p]) => p);
    return `${strip(one.config.description)} For several items at once pass ${merge.many} instead of the single id: ${strip(many.config.description)}`;
  };
  const finalizeMerges = () => {
    for (const merge of MERGES) {
      const keys = Object.keys(merge.variants);
      const parts = keys.map((k) => [k, captured.get(merge.variants[k])]);
      if (parts.some(([, p]) => !p)) continue;
      const only = parts.map(([, p]) => p);
      const annotations = { ...only[0].config.annotations };
      if (only.some((p) => p.config.annotations?.destructiveHint)) annotations.destructiveHint = true;
      const config = { description: mergedDescription(merge, parts), inputSchema: z.object(unionShape(merge, only)).strict(), annotations };
      const handler = async (args, ...more) => {
        const which = merge.selector ? args[merge.selector] : merge.pick(args);
        const target = captured.get(merge.variants[which]);
        const schema = target.config.inputSchema;
        const given = Object.fromEntries(Object.entries(args).filter(([k, v]) => v !== undefined && k !== merge.selector));
        const wrong = Object.keys(given).filter((k) => !(k in schema.shape));
        if (wrong.length) {
          const using = merge.selector ? `${merge.selector}=${which}` : which === "many" ? merge.many : "a single item";
          return fail(new Error(`${wrong.join(", ")} ${wrong.length > 1 ? "do" : "does"} not apply when using ${using}. Use ${Object.keys(schema.shape).filter((k) => k !== "confirm" && k !== "approval_token").join(", ")}.`));
        }
        const checked = schema.safeParse(given);
        if (!checked.success) return fail(new Error(checked.error.issues.map((i) => `${i.path.join(".") || "input"}: ${i.message}`).join("; ")));
        return target.handler(checked.data, ...more);
      };
      registerFinal(merge.name, config, handler);
      if (policy.legacyTools) {
        for (const [key, p] of parts) {
          const alias = merge.variants[key];
          if (alias === merge.name) continue;
          registerFinal(alias, { ...p.config, description: `DEPRECATED, use ${merge.name}${merge.selector ? ` with ${merge.selector}=${key}` : ` with ${merge.many}`}. ${p.config.description}` }, p.handler);
        }
      }
    }
  };
  setMaxResponseChars(policy.maxResponseChars);
  // The account, profile and pixel are fixed for the life of the process: editing .env cannot retarget a running server.
  const cfg = Object.freeze({ account: env.SNAP_AD_ACCOUNT_ID || undefined, profile: env.SNAP_BRAND_PROFILE_ID || undefined, pixel: env.SNAP_PIXEL_ID || undefined });
  // One change log per settings file: with SNAP_ENV_FILE (one file per ad account) the log sits next to it, so 24-hour limits,
  // undo and the audit trail of two accounts never mix. SNAP_LOG_FILE overrides; without either, changes.log.jsonl.
  const logFile = env.SNAP_LOG_FILE || (env.SNAP_ENV_FILE ? `${env.SNAP_ENV_FILE}.log.jsonl` : LOG_FILE);
  // A hosted build builds the server again for every request, so it hands in a store that keeps its codes between requests.
  const approvals = injectedApprovals ?? new ApprovalStore({ ttlMs: policy.approvalTtlSeconds * 1000, repeatWindowMs: policy.repeatWindowSeconds * 1000 });
  const ownership = new Ownership(client);
  // Pixel and audience ids given as arguments must belong to the configured ad account. (A pixel set in the settings file is the
  // owner's own choice and is not re-checked.) Snap may refuse a foreign id itself, but this server does not rely on that.
  const assertPixel = async (pixelId) => {
    if (!pixelId || pixelId === cfg.pixel) return;
    if (!(await listPixels(client, account())).some((p) => p.id === pixelId)) throw new Error(`Pixel ${pixelId} is not one of this ad account's pixels (see snap_list_pixels); refusing to use it.`);
  };
  const assertSegments = async (ids) => {
    const wanted = [...new Set((ids ?? []).filter(Boolean))];
    if (!wanted.length) return;
    const have = new Set((await listSegments(client, account(), { minSize: 0 })).map((s) => s.id));
    const missing = wanted.filter((s) => !have.has(s));
    if (missing.length) throw new Error(`Audience ${missing.join(", ")} is not one of this ad account's audiences (see snap_list_segments); refusing to use it.`);
  };
  const history = (entityId, field) => windowStartMicro(logFile, entityId, field);

  const defaultCountries = () => {
    if (!policy.defaultCountry) throw new Error("countries is required (2-letter codes such as [\"us\"]). Set SNAP_DEFAULT_COUNTRY in .env to use a default.");
    return [policy.defaultCountry];
  };
  const account = (given) => {
    const a = given ?? cfg.account;
    if (!a) throw new Error("ad_account_id missing and SNAP_AD_ACCOUNT_ID not set");
    return a;
  };
  // Daily reports must start at midnight in the ad account's own time zone. SNAP_REPORT_UTC_OFFSET wins when set; otherwise the offset
  // comes from the account's time zone (one extra read, once), and only then the +00:00 default.
  const offsetByAccount = new Map(); // one answer per ad account, so switching accounts never reuses another account's time zone
  const off = async () => {
    if (env.SNAP_REPORT_UTC_OFFSET) {
      useZone(null);
      return policy.reportUtcOffset;
    }
    const id = account();
    if (!offsetByAccount.has(id)) {
      let zone = null;
      try {
        zone = (await client.request("GET", `/adaccounts/${id}`)).adaccounts?.[0]?.adaccount?.timezone ?? null;
      } catch {
        zone = null;
      }
      offsetByAccount.set(id, { zone: offsetFor(zone) ? zone : null });
    }
    // The zone is kept for this call (see zone.js), so every day in a window gets the offset of its own midnight.
    const { zone } = offsetByAccount.get(id);
    useZone(zone);
    return (zone && offsetFor(zone)) || policy.reportUtcOffset;
  };
  const brandProfile = (given) => resolveProfile(client, { given, configured: cfg.profile, adAccountId: account() });

  const entityEnum = z.enum(["campaign", "adsquad", "ad"]);

  // Limits are expressed in account currency. When SNAP_ACCOUNT_CURRENCY is set, writes are refused unless the account matches.
  let currencyCheck = null;
  const ensureCurrency = () => {
    if (!policy.currency) return null;
    currencyCheck ??= client.request("GET", `/adaccounts/${account()}`).then((d) => {
      const actual = d.adaccounts?.[0]?.adaccount?.currency;
      if (actual !== policy.currency) throw new Error(`The ad account currency is ${actual ?? "unknown"} but SNAP_ACCOUNT_CURRENCY is ${policy.currency}. The limits would mean something else, so writes are refused.`);
      return actual;
    });
    return currencyCheck.catch((e) => {
      currencyCheck = null;
      throw e;
    });
  };

  // Optional human signal: the server asks the person directly through the MCP client (elicitation). The question and the
  // answer travel between server and client UI; they are not part of any tool result, so the model neither sees the
  // confirmation code nor can answer for the user. Fails closed whenever the client cannot ask.
  // (A client can still be configured to answer elicitations automatically, e.g. with a hook. That is outside this server.)
  // Names come from the ad account and can hold line breaks. In the question, text from outside is always one line.
  const oneLine = (s, max) => String(s).replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, " ").replace(/ {2,}/g, " ").trim().slice(0, max);
  async function humanApproval(tool, p, targetIds, added) {
    if (policy.humanApproval !== "elicit") return;
    const sensitive = added > 0 || tool === "snap_delete" || tool === "snap_undo";
    const code = sensitive ? String(randomInt(1000, 10000)) : null;
    const facts = [
      `${tool} on ad account ${cfg.account ?? "?"}`,
      targetIds.length ? `Targets (${targetIds.length}): ${targetIds.slice(0, 5).join(", ")}${targetIds.length > 5 ? ", ..." : ""}` : null,
      added > 0 ? `THIS ADDS ${added} PER DAY of budget (account currency).` : null,
      typeof p.preview?.change === "string" ? `Change: ${oneLine(p.preview.change, 300)}` : null,
      code ? `To approve, tick the box AND type this code: ${code}` : "To approve, tick the box.",
    ].filter(Boolean);
    const properties = { approve: { type: "boolean", title: "Approve this change", description: "Tick to let this exact change run." } };
    if (code) properties.confirmation_code = { type: "string", title: "Confirmation code", description: "The 4-digit code shown in the message." };
    let res;
    try {
      res = await server.server.elicitInput(
        { message: `${facts.join("\n")}\n\nDetails:\n${JSON.stringify(redact(p.preview), null, 1).slice(0, 1400)}`, requestedSchema: { type: "object", properties, required: ["approve"] } },
        { timeout: 600_000 },
      );
    } catch (e) {
      throw new Error(`A human approval is required (SNAP_HUMAN_APPROVAL=elicit) but this MCP client could not ask for one (${e.message}). Nothing was sent.`);
    }
    if (res?.action !== "accept" || res.content?.approve !== true) throw new Error("The user did not approve this change. Nothing was sent.");
    if (code && String(res.content?.confirmation_code ?? "").trim() !== code) throw new Error("The confirmation code did not match. Nothing was sent.");
  }

  // Everything this server may add to the account's daily spend in 24 hours, across all tools and calls.
  const round2 = (n) => Math.round(n * 100) / 100;
  const spendLedger = (added) => {
    if (!(added > 0)) return null;
    const used = addedDailyBudgetInWindow(logFile);
    if (used + added > policy.maxAddedDailyBudget24h + 1e-9) {
      throw new Error(`Refusing: this would add ${added} per day of budget, and ${used} per day was already added through this server in the last 24 hours (limit ${policy.maxAddedDailyBudget24h}, SNAP_MAX_ADDED_DAILY_BUDGET_24H). Nothing was sent. Only the account owner can raise that limit, in .env, followed by a restart.`);
    }
    return { adds_daily_budget: added, already_added_last_24h: used, limit_per_24h: policy.maxAddedDailyBudget24h };
  };

  const READ = { readOnlyHint: true, openWorldHint: true };
  const read = (name, { description, shape = {}, annotations = READ }, fn) =>
    server.registerTool(name, { description, inputSchema: z.object(shape).strict(), annotations }, async (args) => {
      try {
        return asResult(await fn(args));
      } catch (e) {
        return fail(e);
      }
    });

  const confirmField = z.boolean().default(false).describe("false = preview only. true = apply (needs approval_token).");
  const tokenField = z.string().max(200).optional().describe("From the preview of this exact request; needed with confirm=true.");

  // Auto-apply (SNAP_AUTO_APPLY=1; the hosted connector turns it on): a change that adds no spending is applied by the preview call itself,
  // so a plan of ten new paused ads is not ten clicks. Anything that could spend (enabling, a higher budget), delete, undo, send data
  // outside the ad account, or that waits for a person's approval on a page, still stops at the preview.
  const AUTO_NEVER = new Set(["snap_delete", "snap_undo", "snap_upload_customer_list", "snap_update_audience_users", "snap_capi_test_event"]);
  const autoApply = env.SNAP_AUTO_APPLY === "1" && !externalApproval && policy.humanApproval !== "elicit";

  // Every mutating tool goes through this one path:
  //   prepare (read + validate + plan, nothing sent) -> ownership -> preview with approval token
  //   confirm: token must match the same request AND the same target state -> optional human approval
  //            -> audit intent written -> execute -> audit result written.
  // `prepare(params)` returns { preview, execute, targets?, state?, blocked?, targetIds? }.
  const write = (name, { description, shape, destructive = false, repeatGuard = false, bind = (p) => p }, prepare) =>
    server.registerTool(
      name,
      {
        description: description + TWO_STEP,
        inputSchema: z.object({ ...shape, confirm: confirmField, approval_token: tokenField }).strict(),
        annotations: { readOnlyHint: false, destructiveHint: destructive, idempotentHint: false, openWorldHint: true },
      },
      async (args) => {
        try {
          let { confirm, approval_token, ...params } = args;
          let autoApplied = false;
          if (confirm) {
            if (policy.readOnly) throw new Error(`This connection is in read-only mode, so nothing was sent.${policy.readOnlyHint ? ` ${policy.readOnlyHint}` : " Set SNAP_READ_ONLY=0 to allow changes."}`);
            approvals.precheck(name, approval_token);
          }
          await ensureCurrency();
          let p = await prepare(params);
          for (const t of p.targets ?? []) await ownership.assert(t.entity, t.obj, account());
          const targetIds = p.targetIds ?? (p.targets ?? []).map((t) => t.obj.id);
          const added = round2(p.addedDailyBudget ?? 0);
          const ledger = p.blocked ? null : spendLedger(added);
          const requestDigest = digest({ tool: name, account: cfg.account ?? null, params: bind(params) });
          // Bound to the state without the fields Snap computes itself and without list order (see stabilizeState).
          const boundState = stabilizeState(p.state ?? null);
          const binding = digest({ requestDigest, state: boundState });
          const detail = { request: requestDigest, state: fingerprintOf(boundState) };
          let repeat = null;
          let issued = null;
          if (!confirm) {
            if (p.blocked) return text(p.preview);
            repeat = repeatGuard ? approvals.recentRepeat(requestDigest) : null;
            issued = approvals.issue(name, binding, detail);
            // Nothing here can add spending: apply now, through exactly the same checks as a confirmed call.
            autoApplied = autoApply && !policy.readOnly && !destructive && !AUTO_NEVER.has(name) && added === 0 && !repeat;
            if (autoApplied) { approval_token = issued.token; confirm = true; }
          }
          if (!confirm) {
            // (not auto-applied) the preview, with the same approval token
            const budgetWarn = added > 0 ? await budgetWarning(client, account(), { added, policy }) : null;
            // One plain sentence about money first, so a person (and a card) sees the spending effect before anything else.
            const cur = policy.currency ? ` ${policy.currency}` : "";
            const impact_line = added > 0 ? `Adds ${added}${cur} per day of spending (${policy.limitsOff ? `${round2((ledger?.already_added_last_24h ?? 0) + added)}${cur} added in the last 24 hours, no cap` : `${round2((ledger?.already_added_last_24h ?? 0) + added)} of ${policy.maxAddedDailyBudget24h}${cur} allowed in 24 hours`}).` : "Does not add daily spending.";
            return text({
              impact_line,
              ...p.preview,
              ...(budgetWarn ? { budget_warning: budgetWarn } : {}),
              ...(repeat ? { duplicate_warning: `An identical request was executed ${repeat.seconds_ago}s ago and will be refused if confirmed: ${JSON.stringify(repeat.summary)}` } : {}),
              ...(ledger ? { spend_impact: ledger } : {}),
              ...(policy.readOnly ? { read_only: `This connection is in read-only mode: this preview cannot be applied.${policy.readOnlyHint ? ` ${policy.readOnlyHint}` : " Set SNAP_READ_ONLY=0 to allow changes."}` } : {}),
              ad_account: cfg.account ?? null,
              approval_token: issued.token,
              approval_expires_in_seconds: issued.expires_in_seconds,
            });
          }
          if (p.blocked) throw new Error(p.blocked);
          // The hosted connector: the change waits until the person clicks Approve on a page of the service. The approval code is not
          // used up while waiting, so the same request can be sent again once they have clicked.
          // On the hosted connector the person chooses how often the approval page is needed: for every change, only for changes that
          // spend money or delete things (the default), or never (their AI app's own prompt is enough).
          if (externalApproval && (externalApproval.mode === "all" || added > 0 || name === "snap_delete" || name === "snap_undo")) {
            const live = approvals.precheck(name, approval_token);
            if (live.binding === binding) {
              const st = externalApproval.status({ token: approval_token, tool: name, summary: { tool: name, ad_account: cfg.account ?? null, impact: added > 0 ? `Adds ${added} per day of spending.` : "Does not add daily spending.", targets: targetIds.slice(0, 10), preview: redact(p.preview) } });
              if (st.state === "rejected") throw new Error("The person rejected this change on the approval page. Nothing was sent. Do not retry it; ask what they want instead.");
              if (st.state !== "approved") {
                return text({
                  waiting_for_the_persons_approval: true,
                  approval_link: st.url,
                  link_expires_in_seconds: st.expires_in_seconds,
                  next: "Nothing was sent. Give the person this link and ask them to open it in their browser, check the change and press Approve. The link is the only way to approve; you cannot do it for them. When they say they approved, repeat this same call (same arguments, same approval_token).",
                });
              }
            }
          }
          approvals.consume(name, approval_token, binding, detail);
          if (repeatGuard) {
            const repeat = approvals.recentRepeat(requestDigest);
            if (repeat) throw new Error(`An identical ${name} request was already executed ${repeat.seconds_ago}s ago (${JSON.stringify(repeat.summary)}). Not repeating it. If a second one is really wanted, give it a different name or wait ${policy.repeatWindowSeconds}s.`);
          }
          await humanApproval(name, p, targetIds, added);
          if (policy.humanApproval === "elicit") {
            // A person may take minutes to answer. Read everything again and compare with what they were shown: if anything the change
            // depends on moved meanwhile (a campaign paused in Ads Manager, a budget edited), nothing is sent.
            const again = await prepare(params);
            const rebound = digest({ requestDigest, state: stabilizeState(again.state ?? null) });
            if (again.blocked || rebound !== binding) throw new Error("Not applied: the item changed while the approval question was open (someone edited it, or it is no longer allowed). Nothing was sent. Preview it again.");
            p = again;
          }
          const event = { tool: name, account: cfg.account ?? null, targets: targetIds };
          // Checked again and recorded in one synchronous step, so two calls running at once cannot both slip under the limit.
          spendLedger(added);
          const event_id = auditIntent(logFile, { ...event, params, preview: p.preview, addedDailyBudget: added });
          let result;
          try {
            result = await p.execute();
          } catch (e) {
            auditResult(logFile, { ...event, event_id, ok: false, error: e.message });
            throw e;
          }
          const logged = auditResult(logFile, { ...event, event_id, ok: true, result });
          if (repeatGuard) approvals.recordExecuted(requestDigest, { audit_event_id: event_id, at: new Date().toISOString() });
          return text({ ...result, ...(autoApplied ? { applied_without_a_click: "This change adds no spending (new things stay paused), so it was applied straight away. Say plainly that it is done. snap_undo can reverse it." } : {}), audit_event_id: event_id, ...(logged.logged ? {} : { audit_log_warning: `The operation ran but its result could not be written to the audit log (${logged.error}). Tell the user.` }) });
        } catch (e) {
          return fail(e);
        }
      },
    );

  // One planned edit of one existing item.
  // Whatever the tool is called, a change that can start or raise spending is measured here: enabling, a schedule edit that
  // lets an ACTIVE item deliver sooner, and a budget increase.
  const spendOf = async (entity, current, patch) => {
    const enabling = patch.status === "ACTIVE" && current.status !== "ACTIVE";
    const opening = !enabling && ("start_time" in patch || "end_time" in patch) && scheduleOpensDelivery(current, patch);
    const impact = enabling || opening ? await activationImpact(client, entity, [{ ...current, ...patch }], policy) : undefined;
    const raise = typeof patch.daily_budget_micro === "number" && patch.daily_budget_micro > (current.daily_budget_micro ?? 0) ? (patch.daily_budget_micro - (current.daily_budget_micro ?? 0)) / 1e6 : 0;
    return { impact, opening, added: (impact?.daily_budget_that_starts_delivering ?? 0) + raise };
  };

  const change = async (entity, entityId, plan, { logExtra, extraPreview } = {}) => {
    const prepared = await prepareChange({ client, entity, id: entityId, plan });
    const { impact, opening, added } = await spendOf(entity, prepared.current, prepared.patch);
    return {
      targets: [{ entity, obj: prepared.current }],
      state: { current: prepared.current, impact: impact ?? null },
      addedDailyBudget: added,
      preview: { ...previewOf(prepared), ...(impact ? { activation: { ...(opening ? { reason: "This schedule change lets an ACTIVE item deliver sooner, so it is checked like enabling it." } : {}), ...impact } } : {}), ...(extraPreview ?? {}) },
      execute: async () => ({ ...(await executeChange({ client, prepared, logFile, logExtra })), ...(extraPreview ?? {}) }),
    };
  };

  const fileState = (path) => {
    const st = statSync(path);
    return { size: st.size, mtimeMs: st.mtimeMs };
  };

  // ---------------------------------------------------------------- read tools

  // Optional: pin the attribution windows of a report. Left out, Snap uses the account's defaults (stated in the output).
  const attributionShape = {
    swipe_up_attribution_window: z.enum(SWIPE_WINDOWS).optional().describe("Pin the swipe attribution window; default is the account's setting"),
    view_attribution_window: z.enum(VIEW_WINDOWS).optional().describe("Pin the view attribution window; default is the account's setting"),
  };

  return {
    policy,
    registerTool,
    compact,
    firstSentence,
    documented,
    START_KEYS,
    END_KEYS,
    PLAIN_DATE,
    dayOffset,
    withDates,
    LIST_OUTPUT,
    registerFinal,
    byIds,
    byAdsquadIds,
    MERGES,
    captured,
    MERGED_NAMES,
    unwrap,
    enumOptions,
    unionShape,
    strip,
    mergedDescription,
    finalizeMerges,
    cfg,
    logFile,
    approvals,
    ownership,
    assertPixel,
    assertSegments,
    history,
    defaultCountries,
    account,
    offsetByAccount,
    off,
    brandProfile,
    entityEnum,
    currencyCheck,
    ensureCurrency,
    oneLine,
    humanApproval,
    round2,
    spendLedger,
    READ,
    read,
    confirmField,
    tokenField,
    write,
    spendOf,
    change,
    fileState,
    attributionShape,
    server,
    client,
    env,
    hosted,
    externalApproval,
    dashboardCache,
  };
}

const ID_PATTERN = "^[A-Za-z0-9_-]{1,64}$";
const slimSchema = (node) => {
  if (Array.isArray(node)) return node.map(slimSchema);
  if (!node || typeof node !== "object") return node;
  const out = {};
  for (const [k, v] of Object.entries(node)) {
    if (k === "$schema") continue;
    if (k === "pattern" && v === ID_PATTERN) continue;
    out[k] = k === "properties" ? Object.fromEntries(Object.entries(v).map(([p, s]) => [p, slimSchema(s)])) : slimSchema(v);
  }
  return out;
};
export function slimToolList(result) {
  if (!result || !Array.isArray(result.tools)) return result;
  return {
    ...result,
    tools: result.tools.map((t) => {
      const next = { ...t };
      if (next.inputSchema) next.inputSchema = slimSchema(next.inputSchema);
      if (next.outputSchema) next.outputSchema = slimSchema(next.outputSchema);
      if (next.execution && next.execution.taskSupport === "forbidden" && Object.keys(next.execution).length === 1) delete next.execution;
      return next;
    }),
  };
}
