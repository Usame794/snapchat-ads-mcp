// One of these per user. It owns that user's private database (logs, settings, the encrypted Snapchat token) and runs the tools for
// that user only. It is reachable only through the Worker's binding, and /internal/* only from our own sign-in code (the public
// route rebuilds the address, so a caller can never choose the path).
import { DurableObject } from "cloudflare:workers";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { z } from "zod";
import { registerTools } from "../src/tools.js";
import { BRAND } from "../src/brand.js";
import { listAdAccounts, pickAccount } from "../src/oauth.js";
import { SnapClient } from "../src/snap.js";
import { useAssets, useAppDomain } from "../src/apps.js";
import { useStorage } from "../src/storage.js";
import { registerUserDatabase, userStorage } from "./store.js";
import { PersistentApprovalStore } from "./approvals.js";
import { OutsideApprovals } from "./outside-approval.js";
import { outsideApprovalOn } from "./access.js";
import { check } from "./limits.js";
import { openToken, sealToken } from "./crypto.js";
import { upstreamFetch } from "./snap-identity.js";
import assets from "./assets.generated.js";
import { INSTRUCTIONS } from "../src/instructions.js";

useAssets(assets);
useStorage(userStorage);

const ID = /^[A-Za-z0-9_-]{8,128}$/;
const json = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { "Content-Type": "application/json" } });

export class UserSession extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.userId = null;
    this.client = null;
    this.hits = []; // times of this person's recent requests, for the per-user limit
  }

  setting(key) {
    return this.ctx.storage.sql.exec("SELECT value FROM settings WHERE key = ?", key).toArray()[0]?.value ?? null;
  }
  put(key, value) {
    this.ctx.storage.sql.exec("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", key, value);
  }

  async fetch(req) {
    const userId = req.headers.get("x-user-id") ?? "";
    if (!ID.test(userId)) return new Response("Bad user", { status: 400 });
    if (this.userId && this.userId !== userId) return new Response("Wrong user", { status: 403 });
    if (!this.userId) {
      registerUserDatabase(userId, this.ctx.storage.sql);
      this.ctx.storage.sql.exec("CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)");
      this.userId = userId;
    }
    const path = new URL(req.url).pathname;
    if (path === "/internal/connect" && req.method === "POST") return this.connect(await req.json());
    if (path === "/internal/approval" && req.method === "POST") return this.approvalPage(await req.json());
    if (path === "/mcp") return this.mcp(req);
    return new Response("Not found", { status: 404 });
  }

  outside() {
    return new OutsideApprovals(this.ctx.storage.sql, { publicUrl: this.env.PUBLIC_URL });
  }

  // The approval page asks here: what is waiting, and the person's answer. Only our own Worker can reach this route, and only after it
  // checked the signed-in cookie for this very user.
  async approvalPage({ id, decide }) {
    if (typeof id !== "string" || !/^[A-Za-z0-9_-]{16,64}$/.test(id)) return json({ found: false });
    const store = this.outside();
    if (decide === "approve" || decide === "reject") return json({ ...store.decide(id, decide === "approve"), found: true });
    const item = store.get(id);
    return json(item ? { found: true, ...item } : { found: false });
  }

  async connect({ refreshToken, adAccounts }) {
    if (typeof refreshToken !== "string" || !/^[A-Za-z0-9._~+/=-]{10,4096}$/.test(refreshToken)) return new Response("Bad token", { status: 400 });
    this.put("refresh", await sealToken(this.env, this.userId, refreshToken));
    const accounts = Array.isArray(adAccounts) ? adAccounts.filter((a) => a && typeof a.id === "string").slice(0, 200) : [];
    this.put("accounts", JSON.stringify(accounts.map((a) => ({ id: a.id, name: String(a.name ?? "").slice(0, 120) }))));
    if (accounts.length === 1) this.put("account", accounts[0].id);
    this.client = null; // use the new token from the next request on
    return json({ ok: true, accounts: accounts.length });
  }

  async disconnect() {
    this.client = null;
    this.ctx.storage.sql.exec("DELETE FROM settings");
    this.ctx.storage.sql.exec("DELETE FROM log");
    this.ctx.storage.sql.exec("DROP TABLE IF EXISTS approvals");
    this.ctx.storage.sql.exec("DROP TABLE IF EXISTS outside_approvals");
  }

  async snapClient() {
    if (this.client) return this.client;
    const sealed = this.setting("refresh");
    if (!sealed) return null;
    const env = { SNAP_CLIENT_ID: this.env.SNAP_CLIENT_ID, SNAP_CLIENT_SECRET: this.env.SNAP_CLIENT_SECRET, SNAP_REFRESH_TOKEN: await openToken(this.env, this.userId, sealed), SNAP_BROKER_URL: "off" };
    this.client = new SnapClient({
      env,
      fetchImpl: upstreamFetch(this.env),
      // Snapchat sometimes issues a new refresh token; keep it, or the connection stops working later.
      onNewRefreshToken: (token) => this.ctx.waitUntil(sealToken(this.env, this.userId, token).then((s) => this.put("refresh", s))),
    });
    return this.client;
  }

  // Cloudflare's free plan allows 50 outgoing requests per call. A tool that would go over (a huge account read in full) gets a plain
  // message at 40, which leaves room for token refreshes and retries, instead of Cloudflare's cryptic error. One counter per call.
  // Cloudflare's free plan allows 50 outgoing requests per call, so a call is stopped at 40. On the Workers Paid plan (PAID_PLAN=1 in
  // wrangler.toml) the platform allows 10,000, so the cap is 900 and the big-account tools read much more at once.
  requestCap() { return Number(this.env.REQUEST_CAP) > 0 ? Number(this.env.REQUEST_CAP) : this.env.PAID_PLAN === "1" ? 900 : 40; }
  limited(base) {
    const client = Object.create(base);
    let used = 0;
    client.request = async (...args) => {
      if (++used > this.requestCap()) throw new Error("This account is too big to read in one step on the free hosting plan (Cloudflare allows about 50 outgoing requests per call). Ask about one campaign or ad squad instead, for example find it by name first with snap_find, then use its id.");
      return base.request.apply(base, args);
    };
    return client;
  }

  // sha256 of the exact connector address, first 32 hex characters, plus claudemcpcontent.com (Anthropic's documented format).
  async cardDomain() {
    const url = `${String(this.env.PUBLIC_URL ?? "").replace(/\/+$/, "")}/mcp`;
    if (!url.startsWith("https://") && !url.startsWith("http://localhost")) return null;
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(url));
    return `${[...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 32)}.claudemcpcontent.com`;
  }

  async mcp(req) {
    // One person's AI app cannot send more than this many requests a minute (a runaway loop would otherwise hammer Snapchat for them).
    const perMin = Number(this.env.RL_MCP_PER_MIN) > 0 ? Number(this.env.RL_MCP_PER_MIN) : this.env.PAID_PLAN === "1" ? 300 : 120;
    const gate = check(this.hits, perMin, 60_000);
    if (!gate.allowed) return new Response(JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32029, message: `Too many requests. Wait ${gate.retryAfter} seconds and try again.` } }), { status: 429, headers: { "Content-Type": "application/json", "Retry-After": String(gate.retryAfter) } });
    useAppDomain(await this.cardDomain());
    const base = await this.snapClient();
    const client = base ? this.limited(base) : null;
    if (!client) return json({ jsonrpc: "2.0", id: null, error: { code: -32001, message: "Not connected to Snapchat. Disconnect and sign in again." } }, 401);
    const writes = req.headers.get("x-writes") === "1";
    // How often this person wants the approval page: never ("none", the default: their AI app's own prompt is the approval), only for changes that
    // spend money or delete ("spend"), or for every change ("all"). It is something they ask for on the sign-in page.
    const approvalMode = req.headers.get("x-approval") === "all" ? "all" : req.headers.get("x-approval") === "spend" ? "spend" : "none";
    const server = new McpServer({ name: "ads-mcp-for-snapchat", version: "0.11.22-hosted", ...BRAND }, { instructions: INSTRUCTIONS });
    // The shared tools register their own snap_connect, which saves settings in files on a computer. Here there is no computer, so
    // that one is skipped (the filter is in place before registerTools binds the register function) and the hosted one below is used.
    const realRegister = server.registerTool.bind(server);
    // snap_upload_media reads a file from a computer; here pictures and videos come from a link (snap_upload_media_from_url).
    server.registerTool = (name, ...rest) => (name === "snap_connect" || name === "snap_upload_media" ? undefined : realRegister(name, ...rest));
    const text = (obj, isError = false) => ({ content: [{ type: "text", text: typeof obj === "string" ? obj : JSON.stringify(obj, null, 2) }], ...(isError ? { isError: true } : {}) });
    realRegister("snap_connect", {
      description: "Choose which Snapchat ad account this connection uses. Call with no arguments to list the ad accounts you can reach and the one in use; then call again with ad_account_id to pick one. The choice is remembered. (Signing in is done when you add the connector.)",
      inputSchema: { ad_account_id: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/).optional().describe("The ad account id to use. Omit to list."), ad_account_name: z.string().min(1).max(100).optional().describe("Or choose by (part of) the name, for example: Zyros"), profile_id: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/).optional().describe("Remember this public profile id for new creatives (see snap_list_profiles), so it is not asked again"), auto_apply: z.boolean().optional().describe("false = always stop at a preview, even for changes that add no spending (default true: such changes are applied straight away). Remembered.") },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    }, async ({ ad_account_id, ad_account_name, profile_id, auto_apply }) => {
      try {
        if (profile_id) this.put("profile", profile_id);
        if (typeof auto_apply === "boolean") this.put("autoapply", auto_apply ? "1" : "0");
        const accounts = await listAdAccounts(client);
        const current = this.setting("account");
        if (ad_account_name && !ad_account_id) {
          const picked = pickAccount(accounts, { name: ad_account_name });
          if (picked.candidates) return text({ ambiguous: true, matches: picked.candidates.map(({ id, name, currency, organization }) => ({ id, name, currency, organization })), next: "More than one ad account matches. Ask the person which one, then call snap_connect again with its ad_account_id (or a longer name)." });
          if (!picked.chosen) throw new Error(`No ad account of this sign-in matches "${ad_account_name}". Call snap_connect with no arguments to list them.`);
          ad_account_id = picked.chosen.id;
        }
        if (!ad_account_id) {
          return text({ connected: true, current_ad_account: current, default_profile: this.setting("profile") ?? null, ad_accounts: accounts.map(({ id, name, currency, organization }) => ({ id, name, currency, organization })), next: accounts.length ? "Ask the person which ad account to use, then call snap_connect with its ad_account_id." : "This sign-in reaches no ad account. Check the Snapchat account you signed in with." });
        }
        const chosen = accounts.find((a) => a.id === ad_account_id);
        if (!chosen) throw new Error("That ad account is not one this sign-in can reach. Call snap_connect with no arguments to list them.");
        // Switching is allowed from the chat. It is safe: every preview names the account, an approval is bound to the account it was
        // made for, and ownership is checked on every write. Making someone sign in again (without a choice of account) only trapped
        // people with several ad accounts on the first one.
        this.put("account", chosen.id);
        if (/^[A-Z]{3}$/.test(chosen.currency ?? "")) this.put("currency", chosen.currency);
        return text({ ok: true, account: { id: chosen.id, name: chosen.name, currency: chosen.currency }, switched_from: current && current !== chosen.id ? current : undefined, next: "Used from your next request on. Say which account is now in use, and call snap_ping to check." });
      } catch (e) {
        return text(`Error: ${e.message}`, true);
      }
    });
    // Registered first: the shared tool code filters whatever is registered after it by its own list of tool names.
    server.registerTool("snap_disconnect", {
      description: "Delete everything this service stores about you (your Snapchat connection, settings and change log). Also revoke the app in Snapchat Business Manager. Needs confirm=true.",
      inputSchema: { confirm: z.boolean().optional().describe("Set true to delete everything.") },
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    }, async ({ confirm }) => {
      if (confirm !== true) return { content: [{ type: "text", text: "This deletes your stored Snapchat connection, settings and change log. Call again with confirm=true to do it." }] };
      await this.disconnect();
      return { content: [{ type: "text", text: "Deleted. Now revoke the app in Snapchat Business Manager (Business Details > Apps)." }] };
    });
    registerTools(server, client, {
      SNAP_TOOLSETS: "all",
      // Spending caps are ON by default (highest daily budget and bid, and how fast they may rise per step and per 24 hours). The operator can
      // raise them with HOSTED_MAX_DAILY_BUDGET and HOSTED_MAX_BID, or remove them with HOSTED_LIMITS=off.
      ...(String(this.env.HOSTED_LIMITS ?? "").toLowerCase() === "off" ? { SNAP_LIMITS: "off" } : {
        ...(this.env.HOSTED_MAX_DAILY_BUDGET ? { SNAP_MAX_DAILY_BUDGET: String(this.env.HOSTED_MAX_DAILY_BUDGET) } : {}),
        ...(this.env.HOSTED_MAX_BID ? { SNAP_MAX_BID: String(this.env.HOSTED_MAX_BID) } : {}),
      }),
      SNAP_COMPACT: "1",
      // A change that adds no spending is applied by its preview call (no click per item). The operator can switch it off for everyone
      // with HOSTED_AUTO_APPLY=0, and a person can switch it off for themselves with snap_connect (auto_apply: false).
      SNAP_AUTO_APPLY: this.env.HOSTED_AUTO_APPLY === "0" || this.setting("autoapply") === "0" ? "0" : "1",
      SNAP_REQUEST_BUDGET: String(Math.max(40, this.requestCap() - 40)),
      SNAP_LOG_FILE: `${this.userId}/changes.jsonl`,
      SNAP_AD_ACCOUNT_ID: this.setting("account") ?? "",
      SNAP_BRAND_PROFILE_ID: this.setting("profile") ?? "",
      SNAP_ACCOUNT_CURRENCY: this.setting("currency") ?? "",
      ...(writes ? {} : { SNAP_READ_ONLY: "1", SNAP_READ_ONLY_HINT: "This connection is read-only because \"Allow changes\" was off when you signed in. To launch or change things, remove the connector in your AI app, add it again and leave \"Allow changes\" ticked on the sign-in page. A new chat is not enough." }),
    }, { approvals: new PersistentApprovalStore(this.ctx.storage.sql), externalApproval: writes && outsideApprovalOn(this.env) && approvalMode !== "none" ? Object.assign(this.outside(), { mode: approvalMode }) : null, hosted: true, dashboardCache: (this.dashboardCache ??= new Map()) /* one per person: this object is that person's own */ });
    const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    await server.connect(transport);
    return transport.handleRequest(req);
  }
}
