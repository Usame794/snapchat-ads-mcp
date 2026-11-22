// One of these per user. It owns that user's private database (logs, settings, the encrypted Snapchat token) and runs the tools for
// that user only. It is reachable only through the Worker's binding, and /internal/* only from our own sign-in code (the public
// route rebuilds the address, so a caller can never choose the path).
import { DurableObject } from "cloudflare:workers";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { z } from "zod";
import { registerTools } from "../src/tools.js";
import { SnapClient } from "../src/snap.js";
import { useAssets } from "../src/apps.js";
import { useStorage } from "../src/storage.js";
import { registerUserDatabase, userStorage } from "./store.js";
import { openToken, sealToken } from "./crypto.js";
import { upstreamFetch } from "./snap-identity.js";
import assets from "./assets.generated.js";

useAssets(assets);
useStorage(userStorage);

const ID = /^[A-Za-z0-9_-]{8,128}$/;
const json = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { "Content-Type": "application/json" } });

export class UserSession extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.userId = null;
    this.client = null;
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
    if (path === "/mcp") return this.mcp(req);
    return new Response("Not found", { status: 404 });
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

  async mcp(req) {
    const client = await this.snapClient();
    if (!client) return json({ jsonrpc: "2.0", id: null, error: { code: -32001, message: "Not connected to Snapchat. Disconnect and sign in again." } }, 401);
    const writes = req.headers.get("x-writes") === "1";
    const server = new McpServer({ name: "ads-mcp-for-snapchat-remote", version: "0.0.0" });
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
      SNAP_TOOLSETS: "core",
      SNAP_LOG_FILE: `${this.userId}/changes.jsonl`,
      SNAP_AD_ACCOUNT_ID: this.setting("account") ?? "",
      ...(writes ? {} : { SNAP_READ_ONLY: "1" }),
    });
    const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    await server.connect(transport);
    return transport.handleRequest(req);
  }
}
