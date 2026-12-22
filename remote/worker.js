// Hosted version. Sign-in is handled by Cloudflare's OAuth library; /mcp is the protected MCP endpoint.
// Access is set by ALLOWED_MEMBERS (a list of Snapchat member ids, or "*" for everyone) and BLOCKED_MEMBERS (always refused).
import { OAuthProvider } from "@cloudflare/workers-oauth-provider";
import { handle } from "./auth.js";
import { writesDisabled, outsideApprovalOn } from "./access.js";
export { UserSession } from "./user-session.js";
export { RateLimiter } from "./limiter.js";
import { limitFor } from "./limits.js";
import { aliasMcpRoot } from "./endpoint.js";

const apiHandler = {
  async fetch(req, env, ctx) {
    const userId = ctx.props?.userId;
    if (typeof userId !== "string") return new Response("Unauthorized", { status: 401 });
    // Rebuild the request: only our own user id and write flag go in, whatever the caller sent.
    const headers = new Headers({ "content-type": req.headers.get("content-type") ?? "application/json", accept: req.headers.get("accept") ?? "application/json, text/event-stream", "x-user-id": userId, "x-writes": !writesDisabled(env) && ctx.props.writes === true && ctx.auth?.scope?.includes("mcp:write") ? "1" : "0", "x-approval": !outsideApprovalOn(env) ? "none" : ctx.auth?.scope?.includes("mcp:page-all") ? "all" : ctx.auth?.scope?.includes("mcp:page-spend") ? "spend" : "none" });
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
// Returns a 429 response when this address is over its limit, otherwise null.
async function limited(req, env, rule) {
  const ip = req.headers.get("cf-connecting-ip") || "unknown";
  const stub = env.RATE_LIMITER.get(env.RATE_LIMITER.idFromName(`${rule.bucket}:${ip}`));
  const r = await (await stub.fetch(`https://limit/?limit=${rule.limit}&windowMs=${rule.windowMs}`)).json();
  if (r.allowed) return null;
  return new Response("Too many requests. Please wait and try again.", { status: 429, headers: { "Retry-After": String(r.retryAfter), "Content-Type": "text/plain" } });
}

export default {
  fetch(incoming, env, ctx) {
    const req = aliasMcpRoot(incoming);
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
        scopesSupported: ["mcp:read", "mcp:write", "mcp:page-all", "mcp:page-spend", "mcp:page-none"],
        resourceMetadata: { resource: `${base}/mcp`, authorization_servers: [base] },
        accessTokenTTL: 3600,
      });
      providerFor = base;
    }
    // Public sign-in endpoints are limited per IP address (Cloudflare sets cf-connecting-ip itself; a caller cannot choose it).
    const rule = limitFor(new URL(req.url).pathname, env);
    if (rule && env.RATE_LIMITER) return limited(req, env, rule).then((res) => res ?? provider.fetch(req, env, ctx));
    return provider.fetch(req, env, ctx);
  },
};
