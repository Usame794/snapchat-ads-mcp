// One of these per user. It owns that user's private database and runs the tools for that user only.
import { DurableObject } from "cloudflare:workers";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { registerTools } from "../src/tools.js";
import { useAssets } from "../src/apps.js";
import { useStorage } from "../src/storage.js";
import { registerUserDatabase, userStorage } from "./store.js";
import assets from "./assets.generated.js";

useAssets(assets);
useStorage(userStorage);

// Until real sign-in exists there is no Snapchat connection: every call that needs one fails with a clear message.
const noConnection = { account: null, get: async () => { throw new Error("Not connected to Snapchat yet"); }, request: async () => { throw new Error("Not connected to Snapchat yet"); } };

export class UserSession extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.userId = null;
  }

  async fetch(req) {
    const userId = req.headers.get("x-user-id");
    if (!this.userId) {
      registerUserDatabase(userId, this.ctx.storage.sql);
      this.userId = userId;
    } else if (userId !== this.userId) {
      return new Response("Wrong user", { status: 403 });
    }
    const url = new URL(req.url);
    if ((url.pathname === "/dev/log") && this.env.ALLOW_INSECURE_SPIKE === "1") {
      userStorage.append(`${userId}/changes.jsonl`, JSON.stringify({ at: new Date().toISOString(), tool: "dev", note: url.searchParams.get("note") }) + "\n");
      return new Response("ok");
    }
    if (url.pathname === "/dev/read" && this.env.ALLOW_INSECURE_SPIKE === "1") {
      return new Response(JSON.stringify({ text: userStorage.read(`${userId}/changes.jsonl`), stamp: userStorage.stamp(`${userId}/changes.jsonl`) }));
    }
    const server = new McpServer({ name: "ads-mcp-for-snapchat-remote", version: "0.0.0" });
    registerTools(server, noConnection, { SNAP_TOOLSETS: "core", SNAP_LOG_FILE: `${userId}/changes.jsonl`, SNAP_READ_ONLY: "1" });
    const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    await server.connect(transport);
    return transport.handleRequest(req);
  }
}
