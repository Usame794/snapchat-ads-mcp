// The pages a person sees when connecting: consent, then Snapchat's own sign-in, then back here. Wording matters: say plainly what
// is stored and what the app can do. Everything that came from the client app (its name, address) is escaped before it is shown.
import { AuthorizationError, authorizationErrorRedirect } from "@cloudflare/workers-oauth-provider";
import { need, readUserCookie, signUserCookie, userIdFor } from "./crypto.js";
import { LOGO_SVG, WEBSITE } from "../src/brand.js";
import { ICON_PNG_BASE64 } from "../src/brand-png.js";

const ICON_PNG = Uint8Array.from(atob(ICON_PNG_BASE64), (c) => c.charCodeAt(0));
import { memberAccess, writesDisabled, outsideApprovalOn } from "./access.js";
import { exchangeCode, loadIdentity, snapAuthorizeUrl } from "./snap-identity.js";

const esc = (v) => String(v).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const STYLE = "body{font:16px/1.5 system-ui,sans-serif;max-width:34rem;margin:2.5rem auto;padding:0 1rem}button{font:inherit;padding:.5rem 1rem;margin-right:.5rem}.warn{background:#fff4d6;padding:.6rem;border-radius:.4rem}.brand{display:flex;align-items:center;gap:.6rem;margin-bottom:1.2rem}.foot{margin-top:2.5rem;font-size:.85rem;opacity:.75}@media(prefers-color-scheme:dark){body{background:#111;color:#eee}a{color:#8ab4ff}.warn{background:#4a3b10}}";

function page(title, body, { headers = new Headers(), status = 200 } = {}) {
  headers.set("Content-Type", "text/html; charset=utf-8");
  headers.set("Cache-Control", "no-store");
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Referrer-Policy", "no-referrer"); // the approval link must not travel to another site in a Referer header
  if (!headers.has("Content-Security-Policy")) headers.set("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; frame-ancestors 'none'");
  return new Response(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title><link rel="icon" type="image/svg+xml" href="/favicon.svg"><link rel="icon" type="image/png" sizes="192x192" href="/icon.png"><link rel="apple-touch-icon" href="/apple-touch-icon.png"><style>${STYLE}</style><header class="brand">${LOGO_SVG.replace("<svg ", '<svg width="36" height="36" ')}<strong>MCP for Snapchat Ads</strong></header>${body}<footer class="foot"><a href="${WEBSITE}">Open source on GitHub</a> · <a href="/privacy">What is stored</a> · <a href="/terms">Terms</a> · <a href="/support">Support</a></footer>`, { status, headers });
}

const home = (origin) => `<h1>Run your Snapchat ads from your AI assistant</h1>
<p>Ask in plain words, get a short answer, and approve anything that could cost money before it happens. Reports, audits, billing checks, and launching or editing campaigns, ad squads, creatives, ads and audiences. Everything created starts <strong>paused</strong>, and a change that could spend money (enabling, a higher budget), delete or undo is previewed first. A change that adds no spending, like a new paused ad, is applied straight away and can be undone.</p>
<h2>What you can ask</h2>
<ul>
<li>"How is my account doing this week?"</li>
<li>"Which ad squads are not spending, and why?"</li>
<li>"Is my billing healthy? Any overdue invoice?"</li>
<li>"Launch a lead campaign" or "Build a Story ad from these photos"</li>
<li>"Undo the last change"</li>
</ul>
<h2>Connect in 2 minutes</h2>
<ol>
<li>In your AI app add this address as a <strong>custom connector</strong>: <code>${esc(origin)}/mcp</code><br><span class="foot">The address must end with <strong>/mcp</strong>. Claude: Settings, Connectors, Add custom connector. ChatGPT: Settings, Apps, Advanced settings, Developer mode, then create a connector with OAuth.</span></li>
<li>Press <strong>Connect</strong> and sign in with the Snapchat login you use for Ads Manager. "Allow changes" is ticked by default so you can launch and edit things; untick it if you only want to look.</li>
<li>Say: <code>Use snap_start_here</code></li>
</ol>
<p class="warn">There is <strong>no spending cap</strong> on this service: you decide the amounts, so keep your AI app's permission prompt on for tools that change things. It is unofficial, run by one independent maintainer, and <strong>not independently reviewed</strong>. Your Snapchat login token is kept encrypted and the operator could decrypt it, so sign in only if you trust the operator. Read the <a href="/terms">terms</a> and <a href="/privacy">what is stored</a> first.</p>`;
const TERMS = `<h1>Terms of use</h1>
<p><strong>Unofficial.</strong> This service is run by an independent maintainer. It is <strong>not made, endorsed or supported by Snap Inc.</strong> "Snapchat" is a trademark of Snap Inc., used only to say which service this works with.</p>
<ul>
<li><strong>You are in control of your ad account.</strong> The service acts only when your AI assistant asks it to, using your own Snapchat sign-in. Review every preview before approving. Changes can spend real money.</li>
<li><strong>Safety rules</strong> (previews, your AI app's own permission prompt, everything created paused) reduce mistakes. <strong>This service puts no cap on budgets or bids</strong>: you decide the amounts. They do not guarantee that nothing goes wrong. You are responsible for what is approved and for the spending in your ad account.</li>
<li><strong>Your use of Snapchat's API</strong> is subject to Snap's own terms (Developer Terms and Business Tools Terms). Do not use this service in a way those terms forbid.</li>
<li><strong>No warranty.</strong> The service is provided as is, may change or stop at any time, and may be limited or blocked to protect other people or the service. The maintainer is not liable for losses from using it.</li>
<li><strong>Leaving:</strong> use <code>snap_disconnect</code> to delete what is stored about you, and revoke the app in Snapchat Business Manager.</li>
</ul><p>See <a href="/privacy">What is stored</a> for the data side.</p>`;
const SUPPORT = `<h1>Support</h1>
<p>Questions, problems or a request to remove your data: open an issue on GitHub: <a href="${WEBSITE}/issues">${WEBSITE}/issues</a>. <strong>Never post tokens, passwords or screenshots with account ids in a public issue.</strong></p>
<p>To report a security problem privately, follow the instructions in the <a href="${WEBSITE}/blob/main/SECURITY.md">security policy</a>.</p>
<p>To delete your data yourself, ask your AI assistant to run <code>snap_disconnect</code> (confirm when asked), then revoke the app in Snapchat Business Manager.</p>`;
const PRIVACY = `<h1>What is stored</h1><ul>
<li>Your Snapchat sign-in token (a refresh token), <strong>encrypted</strong>, so the app can reach your ad account for you. <strong>The operator of this service holds the keys and could decrypt it.</strong> Only sign in if you trust the operator.</li>
<li>A log of changes made through this service (what changed, when), used for undo, and the previews waiting to be applied (deleted after an hour).</li>
<li>If you upload a customer list through the chat, the emails or phone numbers pass through this service's memory for that moment so they can be hashed. They are <strong>not stored or logged</strong>; only the SHA-256 hashes go to Snapchat.</li>
<li>Your Snapchat member id is not stored; a one-way code made from it is, so your data stays yours.</li>
</ul><p>You can disconnect at any time with the <code>snap_disconnect</code> tool, which deletes all of this. Also revoke the app in Snapchat Business Manager.</p>`;

function consentPage(details, handle, writes = true, pageChoice = false) {
  const origin = details.clientDomain ? `Published by <strong>${esc(details.clientDomain)}</strong>.` : "This app registered itself; its name is not verified.";
  return `<h1>Allow ${esc(details.clientName)} to use MCP for Snapchat Ads?</h1>
<p>${origin} Access goes to <strong>${esc(details.redirectHost)}</strong>.</p>
${details.redirectIsLoopback ? "<p class='warn'><strong>This sends access to an app on your computer.</strong> Continue only if you just started this from it.</p>" : ""}
<p>Next you sign in with Snapchat. By default the app can <strong>read</strong> your ad account only.</p>
<form method="post"><input type="hidden" name="handle" value="${esc(handle)}">
${writes ? `<p><label><input type="checkbox" name="write" value="1" checked> Allow <strong>changes</strong>: create and edit things (everything new is created paused), after a preview. There is no spending cap on this service: you decide the amounts.</label><br><span class="foot">Your AI app always shows you a preview first. Untick this if you only want to look at your account: you can only change it later by signing in again.</span></p>
${pageChoice ? `<fieldset style="border:1px solid #8884;border-radius:.4rem;margin:.5rem 0"><legend>Do you also want to approve on a page of this service?</legend>
<label><input type="radio" name="approval" value="none" checked> <strong>Never</strong>: my AI app's own prompt is my approval (default). No links.</label><br>
<label><input type="radio" name="approval" value="spend"> Only for changes that <strong>spend money or delete</strong> things</label><br>
<label><input type="radio" name="approval" value="all"> For <strong>every</strong> change</label></fieldset>` : ""}` : "<p class='warn'>Changes are switched off on this service for now. You can only read.</p>"}
<p class="foot">Unofficial service, not affiliated with Snap Inc. By continuing you accept the <a href="/terms">terms</a> and <a href="/privacy">what is stored</a>.</p>
<p><button name="decision" value="approve">Continue to Snapchat</button><button name="decision" value="deny">Deny</button></p></form>`;
}


const APPROVAL_COOKIE = "ads_mcp_who";
const cookieValue = (req, name) => (req.headers.get("cookie") ?? "").split(/;\s*/).map((c) => c.split("=")).find(([k]) => k === name)?.slice(1).join("=");

// The page where the person approves or rejects a change the AI asked for. The link alone is not enough: this browser must also hold the
// cookie made when they signed in, which the AI app never sees, and the change must belong to that person's own database.
async function approvalPage(req, env, id) {
  const noStore = new Headers();
  const userId = await readUserCookie(env, cookieValue(req, APPROVAL_COOKIE));
  if (!userId) {
    return page("Approve a change", "<h1>Open this in the browser where you signed in</h1><p>This page can only be used in the browser you used to sign in with Snapchat. If you signed in before this feature existed, remove the connector in your AI app and add it again once, then ask for the change again.</p>", { headers: noStore, status: 403 });
  }
  const stub = env.USER_SESSION.get(env.USER_SESSION.idFromName(userId));
  const ask = async (body) => (await stub.fetch(new Request("https://session/internal/approval", { method: "POST", headers: { "x-user-id": userId, "content-type": "application/json" }, body: JSON.stringify({ id, ...body }) }))).json();
  if (req.method === "POST") {
    const origin = req.headers.get("origin");
    if (origin && origin !== new URL(req.url).origin) return page("Not allowed", "<h1>Not allowed</h1><p>This request did not come from this page.</p>", { status: 403 });
    const form = await req.formData();
    const decision = form.get("decision") === "approve" ? "approve" : form.get("decision") === "reject" ? "reject" : null;
    if (!decision) return page("Approve a change", "<h1>Nothing chosen</h1>", { status: 400 });
    const r = await ask({ decide: decision });
    if (!r.found) return page("Approve a change", "<h1>Not found</h1><p>This change is not waiting any more.</p>", { status: 404 });
    if (!r.ok) return page("Approve a change", `<h1>Too late</h1><p>This change was already ${esc(r.reason === "expired" ? "expired" : r.reason)}. Ask your AI assistant to preview it again if you still want it.</p>`, { headers: noStore });
    return page("Approve a change", r.status === "approved" ? "<h1>Approved</h1><p>Go back to your AI app and tell it you approved. It will apply this one change now.</p>" : "<h1>Rejected</h1><p>Nothing will be changed.</p>", { headers: noStore });
  }
  const item = await ask({});
  if (!item.found) return page("Approve a change", "<h1>Not found</h1><p>This change is not waiting any more, or it belongs to another sign-in.</p>", { headers: noStore, status: 404 });
  if (item.status !== "pending") return page("Approve a change", `<h1>Already ${esc(item.status)}</h1><p>Nothing more to do here. Ask your AI assistant to preview again if you still want this change.</p>`, { headers: noStore });
  const s = item.summary ?? {};
  const targets = Array.isArray(s.targets) && s.targets.length ? `<p>Targets: ${s.targets.map((t) => `<code>${esc(t)}</code>`).join(", ")}</p>` : "";
  return page("Approve a change", `<h1>Approve this change?</h1><p>Your AI assistant asked to run <strong>${esc(s.tool ?? item.tool)}</strong> on your Snapchat ad account <code>${esc(s.ad_account ?? "?")}</code>.</p><p class="warn">${esc(s.impact ?? "")}</p>${targets}<details open><summary>Details of the change</summary><pre style="white-space:pre-wrap;word-break:break-word">${esc((() => { const t = JSON.stringify(s.preview ?? {}, null, 1); return t.length > 4000 ? `${t.slice(0, 4000)}\n… (shortened: check the rest in your AI app's preview)` : t; })())}</pre></details><p>Created things start paused. This service puts no cap on spending: check the amounts above, because you are the one who decides.</p><form method="post"><p><button name="decision" value="approve">Approve</button><button name="decision" value="reject">Reject</button></p></form>`, { headers: noStore });
}

export async function handle(req, env) {
  const url = new URL(req.url);
  const oauth = env.OAUTH_PROVIDER;
  try {
    if ((url.pathname === "/favicon.ico" || url.pathname === "/icon.png" || url.pathname === "/apple-touch-icon.png") && req.method === "GET") return new Response(ICON_PNG, { headers: { "Content-Type": "image/png", "Cache-Control": "public, max-age=86400" } });
    if ((url.pathname === "/favicon.svg" || url.pathname === "/logo.svg") && req.method === "GET") return new Response(LOGO_SVG, { headers: { "Content-Type": "image/svg+xml", "Cache-Control": "public, max-age=86400" } });
    if (url.pathname === "/" && req.method === "GET") return page("MCP for Snapchat Ads", home(url.origin));
    if (url.pathname === "/privacy" && req.method === "GET") return page("What is stored", PRIVACY);
    if (url.pathname === "/terms" && req.method === "GET") return page("Terms of use", TERMS);
    if (url.pathname === "/support" && req.method === "GET") return page("Support", SUPPORT);

    if (url.pathname === "/authorize" && req.method === "GET") {
      const request = await oauth.parseAuthRequest(req);
      const details = await oauth.describeConsent(request);
      const consent = await oauth.beginConsent(request);
      return page("Connect", consentPage(details, consent.handle, !writesDisabled(env), outsideApprovalOn(env)), { headers: consent.headers });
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
      const scope = form.get("write") === "1" && !writesDisabled(env) ? ["mcp:read", "mcp:write"] : ["mcp:read"];
      if (scope.includes("mcp:write") && outsideApprovalOn(env)) {
        const choice = form.get("approval");
        if (choice === "all") scope.push("mcp:page-all");
        else if (choice === "spend") scope.push("mcp:page-spend");
      }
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
      const access = memberAccess(env, memberId);
      if (!access.allowed) {
        if (access.reason === "blocked") return page("Not available", "<h1>Not available</h1><p>This sign-in cannot be used with this service. If you think this is a mistake, see the Support link below.</p>", { headers: clear, status: 403 });
        return page("Not approved", `<h1>Not approved yet</h1><p>Access is not enabled for this Snapchat sign-in. If you think it should be, send the owner this code: <strong>${esc(memberId)}</strong></p>`, { headers: clear, status: 403 });
      }
      const userId = await userIdFor(env, memberId);
      const writes = original.scope.includes("mcp:write");
      const stub = env.USER_SESSION.get(env.USER_SESSION.idFromName(userId));
      const res = await stub.fetch(new Request("https://session/internal/connect", { method: "POST", headers: { "x-user-id": userId }, body: JSON.stringify({ refreshToken: tokens.refreshToken, adAccounts }) }));
      if (!res.ok) throw new Error(`Could not save the connection (${res.status})`);
      const { redirectTo } = await oauth.completeAuthorization({ request: original, userId, metadata: {}, scope: original.scope, props: { userId, writes } });
      clear.set("Location", redirectTo);
      // Remember, in this browser only, who signed in: the approval page needs it. The AI app never receives this cookie.
      if (outsideApprovalOn(env)) clear.append("Set-Cookie", `${APPROVAL_COOKIE}=${await signUserCookie(env, userId)}; Path=/approve; Max-Age=2592000; HttpOnly; Secure; SameSite=Lax`);
      return new Response(null, { status: 302, headers: clear });
    }
    const approve = /^\/approve\/([A-Za-z0-9_-]{16,64})$/.exec(url.pathname);
    if (approve && (req.method === "GET" || req.method === "POST")) return approvalPage(req, env, approve[1]);
    return new Response("Not found", { status: 404 });
  } catch (e) {
    if (e instanceof AuthorizationError) {
      // Cookie or expiry problems (a page left open for over 10 minutes, a blocked cookie, a reload) get a plain next step.
      const restart = /start again|expired|already used|different browser/i.test(e.message);
      const help = restart ? "<p>This sign-in page only works for 10 minutes and only in the browser tab it was opened in. Go back to your AI app, remove the connector if it is listed, and press Connect again. Use one tab, finish within a few minutes, and make sure this browser allows cookies for this site.</p>" : "";
      return page("Cannot continue", `<h1>Cannot continue</h1><p>${esc(e.message)}</p>${help}`, { status: 400 });
    }
    console.error("auth error", String(e?.message ?? e));
    return page("Something went wrong", "<h1>Something went wrong</h1><p>Please start again from your AI app.</p>", { status: 500 });
  }
}
