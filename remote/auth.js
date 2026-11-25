// The pages a person sees when connecting: consent, then Snapchat's own sign-in, then back here. Wording matters: say plainly what
// is stored and what the app can do. Everything that came from the client app (its name, address) is escaped before it is shown.
import { AuthorizationError, authorizationErrorRedirect } from "@cloudflare/workers-oauth-provider";
import { need, userIdFor } from "./crypto.js";
import { LOGO_SVG, WEBSITE } from "../src/brand.js";
import { exchangeCode, loadIdentity, snapAuthorizeUrl } from "./snap-identity.js";

const esc = (v) => String(v).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const STYLE = "body{font:16px/1.5 system-ui,sans-serif;max-width:34rem;margin:2.5rem auto;padding:0 1rem}button{font:inherit;padding:.5rem 1rem;margin-right:.5rem}.warn{background:#fff4d6;padding:.6rem;border-radius:.4rem}.brand{display:flex;align-items:center;gap:.6rem;margin-bottom:1.2rem}.foot{margin-top:2.5rem;font-size:.85rem;opacity:.75}@media(prefers-color-scheme:dark){body{background:#111;color:#eee}a{color:#8ab4ff}.warn{background:#4a3b10}}";

function page(title, body, { headers = new Headers(), status = 200 } = {}) {
  headers.set("Content-Type", "text/html; charset=utf-8");
  headers.set("Cache-Control", "no-store");
  headers.set("X-Content-Type-Options", "nosniff");
  if (!headers.has("Content-Security-Policy")) headers.set("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; frame-ancestors 'none'");
  return new Response(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title><link rel="icon" type="image/svg+xml" href="/favicon.svg"><style>${STYLE}</style><header class="brand">${LOGO_SVG.replace("<svg ", '<svg width="36" height="36" ')}<strong>Ads MCP for Snapchat</strong></header>${body}<footer class="foot"><a href="${WEBSITE}">Open source on GitHub</a> · <a href="/privacy">What is stored</a> · <a href="${WEBSITE}/issues">Support</a></footer>`, { status, headers });
}

const HOME = `<h1>Connect your Snapchat ads</h1><p>Run and review your Snapchat campaigns from your AI assistant. Everything created starts <strong>paused</strong>, and every change is previewed and checked against your spending limits first.</p><p>This is a <strong>private test</strong> for approved people. To use it, add this address as a connector in your AI app and sign in with Snapchat.</p>`;
const PRIVACY = `<h1>What is stored</h1><ul>
<li>Your Snapchat sign-in token (a refresh token), <strong>encrypted</strong>, so the app can reach your ad account for you. <strong>The operator of this service holds the keys and could decrypt it.</strong> Only sign in if you trust the operator.</li>
<li>A log of changes made through this service (what changed, when), used for spending limits and undo.</li>
<li>Your Snapchat member id is not stored; a one-way code made from it is, so your data stays yours.</li>
</ul><p>You can disconnect at any time with the <code>snap_disconnect</code> tool, which deletes all of this. Also revoke the app in Snapchat Business Manager.</p>`;

function consentPage(details, handle) {
  const origin = details.clientDomain ? `Published by <strong>${esc(details.clientDomain)}</strong>.` : "This app registered itself; its name is not verified.";
  return `<h1>Allow ${esc(details.clientName)} to use Ads MCP for Snapchat?</h1>
<p>${origin} Access goes to <strong>${esc(details.redirectHost)}</strong>.</p>
${details.redirectIsLoopback ? "<p class='warn'><strong>This sends access to an app on your computer.</strong> Continue only if you just started this from it.</p>" : ""}
<p>Next you sign in with Snapchat. By default the app can <strong>read</strong> your ad account only.</p>
<form method="post"><input type="hidden" name="handle" value="${esc(handle)}">
<p><label><input type="checkbox" name="write" value="1"> Also allow <strong>changes</strong>: create and edit things (always created paused), within spending limits, after a preview and your approval.</label></p>
<p><button name="decision" value="approve">Continue to Snapchat</button><button name="decision" value="deny">Deny</button></p></form>`;
}

const allowed = (env, memberId) => {
  const list = String(env.ALLOWED_MEMBERS ?? "").split(/[,;\s]+/).map((s) => s.trim()).filter(Boolean);
  return list.includes("*") || list.includes(memberId);
};

export async function handle(req, env) {
  const url = new URL(req.url);
  const oauth = env.OAUTH_PROVIDER;
  try {
    if ((url.pathname === "/favicon.svg" || url.pathname === "/favicon.ico" || url.pathname === "/logo.svg") && req.method === "GET") return new Response(LOGO_SVG, { headers: { "Content-Type": "image/svg+xml", "Cache-Control": "public, max-age=86400" } });
    if (url.pathname === "/" && req.method === "GET") return page("Ads MCP for Snapchat", HOME);
    if (url.pathname === "/privacy" && req.method === "GET") return page("What is stored", PRIVACY);

    if (url.pathname === "/authorize" && req.method === "GET") {
      const request = await oauth.parseAuthRequest(req);
      const details = await oauth.describeConsent(request);
      const consent = await oauth.beginConsent(request);
      return page("Connect", consentPage(details, consent.handle), { headers: consent.headers });
    }

    if (url.pathname === "/authorize" && req.method === "POST") {
      need(env, "USER_ID_KEY", "TOKEN_KEY");
      if (!env.SNAP_CLIENT_ID || !env.SNAP_CLIENT_SECRET) throw new Error("SNAP_CLIENT_ID or SNAP_CLIENT_SECRET is not set");
      const form = await req.formData();
      const h = String(form.get("handle") ?? "");
      if (form.get("decision") !== "approve") {
        const denied = await oauth.denyConsent(req, h);
        return new Response(null, { status: 302, headers: denied.headers });
      }
      const scope = form.get("write") === "1" ? ["mcp:read", "mcp:write"] : ["mcp:read"];
      const approved = await oauth.approveConsent(req, h, { scope });
      const { state, headers } = await oauth.beginUpstream(approved.request, { data: {}, headers: approved.headers });
      headers.set("Location", snapAuthorizeUrl(env, { client_id: env.SNAP_CLIENT_ID, redirect_uri: `${url.origin}/callback`, state }));
      return new Response(null, { status: 302, headers });
    }

    if (url.pathname === "/callback" && req.method === "GET") {
      const { request: original, headers: clear } = await oauth.finishUpstream(req);
      const back = (error) => { clear.set("Location", authorizationErrorRedirect(original, error)); return new Response(null, { status: 302, headers: clear }); };
      if (url.searchParams.get("error")) return back("access_denied");
      const code = url.searchParams.get("code");
      if (!code) return page("Sign-in failed", "<h1>Sign-in failed</h1><p>Snapchat did not send a sign-in code.</p>", { headers: clear, status: 400 });
      const tokens = await exchangeCode(env, code, `${url.origin}/callback`);
      const { memberId, adAccounts } = await loadIdentity(env, tokens.accessToken);
      if (!allowed(env, memberId)) {
        return page("Not approved", `<h1>Not approved yet</h1><p>This is a private test. If you should have access, send the owner this code: <strong>${esc(memberId)}</strong></p>`, { headers: clear, status: 403 });
      }
      const userId = await userIdFor(env, memberId);
      const writes = original.scope.includes("mcp:write");
      const stub = env.USER_SESSION.get(env.USER_SESSION.idFromName(userId));
      const res = await stub.fetch(new Request("https://session/internal/connect", { method: "POST", headers: { "x-user-id": userId }, body: JSON.stringify({ refreshToken: tokens.refreshToken, adAccounts }) }));
      if (!res.ok) throw new Error(`Could not save the connection (${res.status})`);
      const { redirectTo } = await oauth.completeAuthorization({ request: original, userId, metadata: {}, scope: original.scope, props: { userId, writes } });
      clear.set("Location", redirectTo);
      return new Response(null, { status: 302, headers: clear });
    }
    return new Response("Not found", { status: 404 });
  } catch (e) {
    if (e instanceof AuthorizationError) return page("Cannot continue", `<h1>Cannot continue</h1><p>${esc(e.message)}</p>`, { status: 400 });
    console.error("auth error", String(e?.message ?? e));
    return page("Something went wrong", "<h1>Something went wrong</h1><p>Please start again from your AI app.</p>", { status: 500 });
  }
}
