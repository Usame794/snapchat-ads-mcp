// Hosted version (private test). Sign-in is handled by Cloudflare's OAuth library; /mcp is the protected MCP endpoint.
// Access is limited to the Snapchat member ids in ALLOWED_MEMBERS ("*" would allow everyone; not for now).
import { OAuthProvider } from "@cloudflare/workers-oauth-provider";
import { handle } from "./auth.js";
export { UserSession } from "./user-session.js";

const apiHandler = {
  async fetch(req, env, ctx) {
    const userId = ctx.props?.userId;
    if (typeof userId !== "string") return new Response("Unauthorized", { status: 401 });
    // Rebuild the request: only our own user id and write flag go in, whatever the caller sent.
    const headers = new Headers({ "content-type": req.headers.get("content-type") ?? "application/json", accept: req.headers.get("accept") ?? "application/json, text/event-stream", "x-user-id": userId, "x-writes": ctx.props.writes === true && ctx.auth?.scope?.includes("mcp:write") ? "1" : "0" });
    const sid = req.headers.get("mcp-session-id");
    if (sid) headers.set("mcp-session-id", sid);
    const stub = env.USER_SESSION.get(env.USER_SESSION.idFromName(userId));
    return stub.fetch(new Request("https://session/mcp", { method: req.method, headers, body: req.method === "GET" || req.method === "HEAD" ? undefined : req.body }));
  },
};

// The library wants the public address of this Worker up front, which is only known after deploying, so it comes from the
// PUBLIC_URL setting and the provider is built on first use.
let provider = null;
let providerFor = null;
export default {
  fetch(req, env, ctx) {
    const base = String(env.PUBLIC_URL ?? "").replace(/\/+$/, "");
    if (!base) return new Response("PUBLIC_URL is not set", { status: 503 });
    if (!provider || providerFor !== base) {
      provider = new OAuthProvider({
        apiRoute: "/mcp",
        apiHandler,
        defaultHandler: { fetch: handle },
        authorizeEndpoint: "/authorize",
        tokenEndpoint: "/token",
        clientRegistrationEndpoint: "/register",
        scopesSupported: ["mcp:read", "mcp:write"],
        resourceMetadata: { resource: `${base}/mcp`, authorization_servers: [base] },
        accessTokenTTL: 3600,
      });
      providerFor = base;
    }
    return provider.fetch(req, env, ctx);
  },
};
