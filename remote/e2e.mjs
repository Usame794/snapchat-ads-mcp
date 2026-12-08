// End-to-end check in the local Workers runtime with a fake Snapchat. Not part of `npm test` (needs workerd).
//   node remote/build-assets.mjs && node remote/e2e.mjs
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { APP_URIS } from "../src/apps.js";
import { join } from "node:path";

const W = "http://localhost:8799", S = 8801;
const members = { good: "member-good-1", other: "member-other-2", third: "member-third-3", fourth: "member-fourth-4", blocked: "member-blocked-5" };
let nextMember = members.good, tokenCalls = 0;
const applied = []; // writes that reached the fake Snapchat
const fake = createServer((req, res) => {
  const u = new URL(req.url, "http://x");
  const send = (code, obj, h = {}) => { res.writeHead(code, { "content-type": "application/json", ...h }); res.end(JSON.stringify(obj)); };
  if (u.pathname === "/login/oauth2/authorize") { res.writeHead(302, { Location: `${u.searchParams.get("redirect_uri")}?code=code-${nextMember}&state=${encodeURIComponent(u.searchParams.get("state"))}` }); return res.end(); }
  if (u.pathname === "/login/oauth2/access_token") {
    let body = ""; req.on("data", (d) => (body += d)); req.on("end", () => {
      tokenCalls++;
      const p = new URLSearchParams(body);
      if (p.get("grant_type") === "authorization_code") return send(200, { access_token: `acc-${p.get("code")}`, refresh_token: `refresh-${p.get("code")}-original`, expires_in: 1800 });
      const owner = /^refresh-code-(.+?)-(original|rotated.*)$/.exec(p.get("refresh_token") ?? "")?.[1] ?? members.good;
      return send(200, { access_token: `acc-refreshed-${owner}-${tokenCalls}`, refresh_token: `refresh-code-${owner}-rotated${tokenCalls}-xxxxxxxx`, expires_in: 1800 });
    }); return;
  }
  const auth = req.headers.authorization ?? "";
  const who = auth.startsWith("Bearer acc-code-") ? auth.slice("Bearer acc-code-".length) : (/^Bearer acc-refreshed-(.+)-\d+$/.exec(auth)?.[1] ?? "unknown");
  if (u.pathname === "/v1/me") return send(200, { me: { id: who } });
  if (u.pathname === "/v1/me/organizations") {
    const two = who === members.third || who === members.fourth; // these two members reach two ad accounts
    const accts = two ? [{ id: `acct-${who}-a`, name: "First", currency: "USD" }, { id: `acct-${who}-b`, name: "Second", currency: "EUR" }] : [{ id: `acct-${who}`, name: "Test account", currency: "USD" }];
    return send(200, { organizations: [{ organization: { id: "o1", name: "Org", ad_accounts: accts } }] });
  }
  if (req.method === "GET" && u.pathname.startsWith("/v1/adaccounts/") && u.pathname.endsWith("/campaigns")) return send(200, { request_status: "SUCCESS", campaigns: [{ sub_request_status: "SUCCESS", campaign: { id: "c1", name: `Campaign of ${who}`, status: "PAUSED", ad_account_id: u.pathname.split("/")[3], updated_at: "2026-01-01T00:00:00Z" } }] });
  if (req.method === "GET" && /^\/v1\/adaccounts\/[^/]+$/.test(u.pathname)) { const id = u.pathname.split("/")[3]; return send(200, { request_status: "SUCCESS", adaccounts: [{ sub_request_status: "SUCCESS", adaccount: { id, name: "Test account", currency: "USD", status: "ACTIVE", updated_at: "2026-01-01T00:00:00Z" } }] }); }
  if (req.method === "POST" && /\/v1\/adaccounts\/[^/]+\/campaigns$/.test(u.pathname)) {
    let body = ""; req.on("data", (d) => (body += d)); req.on("end", () => {
      const c = JSON.parse(body || "{}").campaigns?.[0] ?? {};
      applied.push({ path: u.pathname, name: c.name, status: c.status });
      send(200, { request_status: "SUCCESS", campaigns: [{ sub_request_status: "SUCCESS", campaign: { id: "new-campaign-1", ad_account_id: u.pathname.split("/")[3], updated_at: "2026-11-25T00:00:00Z", ...c } }] });
    }); return;
  }
  if (u.pathname === "/v1/campaigns/new-campaign-1") return send(200, { request_status: "SUCCESS", campaigns: [{ sub_request_status: "SUCCESS", campaign: { id: "new-campaign-1", name: "ZZ APPLY", status: "PAUSED", updated_at: "2026-11-25T00:00:00Z" } }] });
  send(404, { error: u.pathname });
});
await new Promise((r) => fake.listen(S, r));

try { await fetch(W + "/"); console.error("Port 8799 is already in use (a leftover test server?). Stop it first."); process.exit(2); } catch {}
const dev = spawn("npx", ["wrangler@4", "dev", "--port", "8799", "--local", "--persist-to", mkdtempSync(join(tmpdir(), "ads-mcp-e2e-")),
  "--var", `DEV_FAKE_SNAP_URL:http://localhost:${S}`, "--var", "SNAP_CLIENT_ID:test-client", "--var", "SNAP_CLIENT_SECRET:test-secret-test-secret-test-secret",
  "--var", `PUBLIC_URL:${W}`, "--var", "HOSTED_PAGE_APPROVAL:1", "--var", "HOSTED_AUTO_APPLY:0", "--var", "RL_REGISTER_PER_HOUR:20", "--var", "RL_MCP_PER_MIN:80", "--var", `USER_ID_KEY:${"u".repeat(40)}`, "--var", `TOKEN_KEY:${"t".repeat(40)}`, "--var", `ALLOWED_MEMBERS:${members.good};${members.third};${members.fourth};${members.blocked}`, "--var", `BLOCKED_MEMBERS:${members.blocked}`], { stdio: ["ignore", "pipe", "pipe"], detached: true, cwd: new URL(".", import.meta.url).pathname });
let log = ""; dev.stdout.on("data", (d) => (log += d)); dev.stderr.on("data", (d) => (log += d));
const stop = () => { try { process.kill(-dev.pid, "SIGTERM"); } catch {} fake.close(); };
for (let i = 0; i < 60; i++) { try { if ((await fetch(W + "/")).ok) break; } catch {} await new Promise((r) => setTimeout(r, 1000)); }

let pass = 0, fail = 0;
const check = (name, ok, extra = "") => { (ok ? pass++ : fail++); console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : "  " + extra}`); };
const jar = new Map();
const cookies = () => [...jar].map(([k, v]) => `${k}=${v}`).join("; ");
const keep = (res) => { for (const c of res.headers.getSetCookie?.() ?? []) { const [kv] = c.split(";"); const i = kv.indexOf("="); const k = kv.slice(0, i), v = kv.slice(i + 1); if (/Max-Age=0/i.test(c) || v === "") jar.delete(k); else jar.set(k, v); } };
const go = async (url, init = {}) => { const res = await fetch(url, { redirect: "manual", ...init, headers: { ...(init.headers ?? {}), cookie: cookies() } }); keep(res); return res; };
const b64u = (b) => Buffer.from(b).toString("base64url");

async function signIn({ member, write, approval }) {
  nextMember = member; jar.clear();
  const reg = await (await fetch(W + "/register", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ redirect_uris: ["http://localhost:9999/cb"], client_name: "Test <b>app</b>", token_endpoint_auth_method: "none", grant_types: ["authorization_code", "refresh_token"], response_types: ["code"] }) })).json();
  const verifier = b64u(randomBytes(32)), challenge = b64u(createHash("sha256").update(verifier).digest());
  const q = new URLSearchParams({ response_type: "code", client_id: reg.client_id, redirect_uri: "http://localhost:9999/cb", scope: "mcp:read mcp:write", state: "st-123", code_challenge: challenge, code_challenge_method: "S256" });
  const page = await go(`${W}/authorize?${q}`);
  const html = await page.text();
  const handle = /name="handle" value="([^"]+)"/.exec(html)?.[1];
  const post = await go(`${W}/authorize`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ handle, decision: "approve", ...(write ? { write: "1" } : {}), ...(approval ? { approval } : {}) }) });
  const snap = await go(post.headers.get("location"));
  const cb = await go(snap.headers.get("location"));
  const loc = cb.headers.get("location") ?? "";
  if (!loc.startsWith("http://localhost:9999/cb")) return { html, page, cbStatus: cb.status, cbBody: await cb.text(), reg };
  const code = new URL(loc).searchParams.get("code");
  const tok = await (await fetch(W + "/token", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type: "authorization_code", code, redirect_uri: "http://localhost:9999/cb", client_id: reg.client_id, code_verifier: verifier }) })).json();
  return { token: tok.access_token, scope: tok.scope, state: new URL(loc).searchParams.get("state"), html, reg, cookie: cookies() };
}
const rpc = (token, method, params, id = 1) => fetch(W + "/mcp", { method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream", ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify({ jsonrpc: "2.0", id, method, params }) });
const text = (r) => r?.result?.content?.[0]?.text ?? JSON.stringify(r);

try {
  const homeHtml = await (await fetch(W + "/")).text();
  check("the home page shows the connector address and the two setup paths", homeHtml.includes(`${W}/mcp`) && /Claude: Settings, Connectors/.test(homeHtml) && /ChatGPT: Settings/.test(homeHtml) && /limits budgets and bids/.test(homeHtml));
  check("home and privacy pages served", (await fetch(W + "/")).ok && (await (await fetch(W + "/privacy")).text()).includes("could decrypt"));
  const fav = await fetch(W + "/favicon.svg");
  check("the logo is served as the site icon, and pages show the brand and links", fav.headers.get("content-type") === "image/svg+xml" && (await fav.text()).includes("<svg") && (await (await fetch(W + "/")).text()).includes("Open source on GitHub"));
  const terms = await (await fetch(W + "/terms")).text(), support = await (await fetch(W + "/support")).text();
  check("terms and support pages are served and say the service is unofficial", /not made, endorsed or supported by Snap/.test(terms) && /issues/.test(support));
  const meta = await fetch(W + "/.well-known/oauth-authorization-server");
  const metaJson = await meta.json().catch(() => ({}));
  check("sign-in discovery (what ChatGPT and other apps read first) lists registration, authorize and token", meta.ok && !!metaJson.registration_endpoint && !!metaJson.authorization_endpoint && !!metaJson.token_endpoint, JSON.stringify(metaJson).slice(0, 200));
  const un = await rpc(null, "tools/list", {});
  check("an unsigned request gets 401 with a pointer to the resource metadata", un.status === 401 && /resource_metadata/.test(un.headers.get("www-authenticate") ?? ""), String(un.headers.get("www-authenticate")));
  const prm = await fetch(W + "/.well-known/oauth-protected-resource/mcp");
  const prmJson = await prm.json().catch(() => ({}));
  check("protected-resource metadata names this server and its sign-in server", prm.ok && String(prmJson.resource).endsWith("/mcp") && (prmJson.authorization_servers ?? []).length > 0, JSON.stringify(prmJson).slice(0, 200));
  check("no token: /mcp is refused", (await rpc(null, "tools/list", {})).status === 401);

  const a = await signIn({ member: members.good, write: false });
  check("sign-in completes and gives a token", !!a.token && a.state === "st-123", JSON.stringify({ s: a.cbStatus, b: a.cbBody?.slice?.(0, 200) }));
  check("consent page escapes the app's name", a.html.includes("Test &#60;b&#62;app&#60;/b&#62;") && !a.html.includes("<b>app</b>"));
  check("read-only unless the box was ticked", a.scope === "mcp:read", a.scope);
  const list = await (await rpc(a.token, "tools/list", {})).json();
  check("tools are served after sign-in", list.result?.tools?.length >= 40, JSON.stringify(list).slice(0, 200));
  const names = (list.result?.tools ?? []).map((t) => t.name);
  check("the hosted connector offers everything: all creation tools, and file-based tools replaced by hosted ones", names.length >= 85 && ["snap_create_pixel_audience", "snap_create_lookalike", "snap_upload_customer_list", "snap_upload_media_from_url"].every((n) => names.includes(n)) && !names.includes("snap_upload_media"), `${names.length} tools`);
  const cl = (list.result?.tools ?? []).find((t) => t.name === "snap_upload_customer_list");
  check("the hosted customer-list tool takes values or a link, not a file path", !!cl?.inputSchema?.properties?.values && !!cl?.inputSchema?.properties?.csv_url && !cl?.inputSchema?.properties?.file_path, JSON.stringify(Object.keys(cl?.inputSchema?.properties ?? {})));
  const dom = await rpc(a.token, "resources/read", { uri: APP_URIS.dashboard }, 7);
  const domBody = await dom.json();
  const expected = createHash("sha256").update(`${W}/mcp`).digest("hex").slice(0, 32) + ".claudemcpcontent.com";
  check("card resource carries Claude's sandbox domain for this server address", domBody.result?.contents?.[0]?._meta?.ui?.domain === expected, JSON.stringify(domBody.result?.contents?.[0]?._meta));
  const camps = await (await rpc(a.token, "tools/call", { name: "snap_list_campaigns", arguments: {} })).json();
  check("real tool reaches (fake) Snapchat as that user's account", text(camps).includes(`Campaign of ${members.good}`), text(camps).slice(0, 300));
  const start = await (await rpc(a.token, "tools/call", { name: "snap_start_here", arguments: {} })).json();
  check("the first-run guide works on the hosted server: connected, states read-only, shows only a masked login", /"connected": true/.test(text(start)) && /READ-ONLY/.test(text(start)) && /"signed_in_as":\s*(null|"[^"]*\*\*\*[^"]*")/.test(text(start)), text(start).slice(0, 300));
  // Every read tool added lately, run in the real Worker runtime. The fake Snapchat returns little, so a plain "could not read" is fine;
  // what must never appear is a crash inside our own code.
  for (const name of ["snap_account_admin", "snap_account_details", "snap_list_profiles", "snap_billing_check", "snap_dashboard", "snap_spend_pacing", "snap_delivery_check", "snap_find"]) {
    const r = await (await rpc(a.token, "tools/call", { name, arguments: name === "snap_find" ? { query: "camp" } : {} })).json();
    check(`${name} does not crash inside the Worker`, !/Cannot read propert|is not a function|\(reading '|TypeError|ReferenceError|\bundefined\b/.test(text(r)) && (r.result || r.error), text(r).slice(0, 300));
  }
  await (await rpc(a.token, "tools/call", { name: "snap_connect", arguments: { profile_id: "prof123" } })).json();
  const again = await (await rpc(a.token, "tools/call", { name: "snap_connect", arguments: {} })).json();
  check("a chosen public profile is remembered for the next request", /"default_profile":\s*"prof123"/.test(text(again)), text(again).slice(0, 300));
  const write = await (await rpc(a.token, "tools/call", { name: "snap_create_campaign", arguments: { name: "ZZ TEST", objective: "TRAFFIC" } })).json();
  check("a write is not allowed without the changes box, and the answer says how to fix it (reconnect, a new chat is not enough)", /read-only|cannot be applied/i.test(text(write)) && /remove the connector/i.test(text(write)) && /new chat is not enough/i.test(text(write)), text(write).slice(0, 400));

  const blk = await signIn({ member: members.blocked, write: false });
  check("a blocked member is refused even though they are on the allowed list", blk.cbStatus === 403 && /Not available/.test(blk.cbBody ?? ""), String(blk.cbStatus));
  const bad = await signIn({ member: members.other, write: false });
  check("member not on the allowlist is refused (403, code shown)", bad.cbStatus === 403 && bad.cbBody.includes(members.other), String(bad.cbStatus));

  const w = await signIn({ member: members.good, write: true });
  check("ticking the changes box grants mcp:write", /mcp:write/.test(w.scope ?? ""), String(w.scope));
  const write2 = await (await rpc(w.token, "tools/call", { name: "snap_create_campaign", arguments: { name: "ZZ TEST", objective: "TRAFFIC" } })).json();
  check("with changes allowed, a write gives a preview with an approval token", /approval_token/.test(text(write2)), text(write2).slice(0, 300));

  // Two approved people: each only ever reaches their own account and their own log.
  const t3 = await signIn({ member: members.third, write: true, approval: "all" });
  const pick0 = await (await rpc(t3.token, "tools/call", { name: "snap_connect", arguments: {} })).json();
  check("two accounts: snap_connect lists both and none is chosen yet", text(pick0).includes(`acct-${members.third}-a`) && text(pick0).includes(`acct-${members.third}-b`) && /"current_ad_account": null/.test(text(pick0)), text(pick0).slice(0, 300));
  const pick1 = await (await rpc(t3.token, "tools/call", { name: "snap_connect", arguments: { ad_account_id: `acct-${members.third}-a` } })).json();
  check("choosing an account works", /"ok": true/.test(text(pick1)), text(pick1).slice(0, 300));
  const pick2 = await (await rpc(t3.token, "tools/call", { name: "snap_connect", arguments: { ad_account_id: `acct-${members.third}-b` } })).json();
  check("with changes allowed, switching accounts from the chat works", /"ok": true/.test(text(pick2)) && text(pick2).includes(`acct-${members.third}-a`), text(pick2).slice(0, 300));
  const back = await (await rpc(t3.token, "tools/call", { name: "snap_connect", arguments: { ad_account_id: `acct-${members.third}-a` } })).json();
  check("and it can switch back", /"ok": true/.test(text(back)), text(back).slice(0, 200));
  const pick3 = await (await rpc(t3.token, "tools/call", { name: "snap_connect", arguments: { ad_account_id: "acct-someone-else" } })).json();
  check("an account the sign-in cannot reach is refused", /not one this sign-in can reach/.test(text(pick3)), text(pick3).slice(0, 300));
  const f4 = await signIn({ member: members.fourth, write: false });
  await rpc(f4.token, "tools/call", { name: "snap_connect", arguments: { ad_account_id: `acct-${members.fourth}-a` } });
  const sw = await (await rpc(f4.token, "tools/call", { name: "snap_connect", arguments: { ad_account_id: `acct-${members.fourth}-b` } })).json();
  check("read-only connection can switch accounts", /"ok": true/.test(text(sw)), text(sw).slice(0, 300));
  const byName = await (await rpc(f4.token, "tools/call", { name: "snap_connect", arguments: { ad_account_name: "second" } })).json();
  check("an ad account can be chosen by name", /"ok": true/.test(text(byName)) && text(byName).includes(`${members.fourth}-b`), text(byName).slice(0, 250));
  const amb = await (await rpc(f4.token, "tools/call", { name: "snap_connect", arguments: { ad_account_name: "s" } })).json();
  check("a name that matches several accounts lists them instead of guessing", /"ambiguous": true/.test(text(amb)) && text(amb).includes(`${members.fourth}-a`) && text(amb).includes(`${members.fourth}-b`), text(amb).slice(0, 250));
  const nomatch = await (await rpc(f4.token, "tools/call", { name: "snap_connect", arguments: { ad_account_name: "zzzz" } })).json();
  check("a name that matches nothing says so", /No ad account of this sign-in matches/.test(text(nomatch)), text(nomatch).slice(0, 200));
  const ping4 = await (await rpc(f4.token, "tools/call", { name: "snap_ping", arguments: {} })).json();
  check("the chosen account is used from the next request on", text(ping4).includes(`acct-${members.fourth}-b`), text(ping4).slice(0, 400));
  const pingG = await (await rpc(a.token, "tools/call", { name: "snap_ping", arguments: {} })).json();
  check("a single account is chosen automatically at sign-in", text(pingG).includes(`acct-${members.good}`), text(pingG).slice(0, 400));
  const c3 = await (await rpc(t3.token, "tools/call", { name: "snap_list_campaigns", arguments: {} })).json();
  const cg = await (await rpc(w.token, "tools/call", { name: "snap_list_campaigns", arguments: {} })).json();
  check("second member sees only their own account", text(c3).includes(`Campaign of ${members.third}`) && !text(c3).includes(members.good), text(c3).slice(0, 200));
  check("first member still sees only their own account", text(cg).includes(`Campaign of ${members.good}`) && !text(cg).includes(members.third));
  const h3 = await (await rpc(t3.token, "tools/call", { name: "snap_change_history", arguments: {} })).json();
  check("second member's change history does not contain the first member's preview", !text(h3).includes("ZZ TEST"), text(h3).slice(0, 200));

  // The part that matters most: a preview on one request, the apply on another.
  const prev = await (await rpc(t3.token, "tools/call", { name: "snap_create_campaign", arguments: { name: "ZZ APPLY", objective: "TRAFFIC" } })).json();
  const tok = /"approval_token":\s*"([^"]+)"/.exec(text(prev))?.[1];
  check("preview gives an approval code and sends nothing to Snapchat", !!tok && applied.length === 0, text(prev).slice(0, 300));
  const clPrev = await (await rpc(t3.token, "tools/call", { name: "snap_upload_customer_list", arguments: { values: ["Ann@example.com", "bob@example.com", "bad"], kind: "email", name: "E2E customers" } })).json();
  check("a customer list from pasted values previews with counts only, and sends nothing", /"valid_unique":\s*2/.test(text(clPrev)) && !/example\.com/.test(text(clPrev)) && applied.length === 0, text(clPrev).slice(0, 300));
  const callApply = () => rpc(t3.token, "tools/call", { name: "snap_create_campaign", arguments: { name: "ZZ APPLY", objective: "TRAFFIC", confirm: true, approval_token: tok } }).then((r) => r.json());
  const waiting = await callApply();
  const link = /"approval_link":\s*"([^"]+)"/.exec(text(waiting))?.[1];
  check("applying waits for the person: a link on the service's own page, nothing sent", !!link && /waiting_for_the_persons_approval/.test(text(waiting)) && applied.length === 0, text(waiting).slice(0, 400));
  const noCookie = await fetch(link, { redirect: "manual" });
  check("the approval page refuses a browser that did not sign in (the AI app has no such cookie)", noCookie.status === 403 && !/Approve this change/.test(await noCookie.text()));
  const wrongPerson = await fetch(link, { redirect: "manual", headers: { cookie: w.cookie } });
  check("another person's sign-in cannot open this person's change", wrongPerson.status === 404, String(wrongPerson.status));
  const bearer = await fetch(link, { redirect: "manual", headers: { authorization: `Bearer ${t3.token}` } });
  check("the AI app's own access token does not open the page", bearer.status === 403);
  const stillWaiting = await callApply();
  check("still nothing sent while the person has not clicked", /waiting_for_the_persons_approval/.test(text(stillWaiting)) && applied.length === 0);
  const pageHtml = await (await fetch(link, { redirect: "manual", headers: { cookie: t3.cookie } })).text();
  check("the person sees what will change, with Approve and Reject", /Approve this change/.test(pageHtml) && /ZZ APPLY/.test(pageHtml) && /value="reject"/.test(pageHtml), pageHtml.slice(0, 300));
  const foreign = await fetch(link, { method: "POST", redirect: "manual", headers: { cookie: t3.cookie, origin: "https://evil.example", "content-type": "application/x-www-form-urlencoded" }, body: "decision=approve" });
  check("a click that comes from another website is refused", foreign.status === 403 && applied.length === 0);
  const click = await fetch(link, { method: "POST", redirect: "manual", headers: { cookie: t3.cookie, origin: W, "content-type": "application/x-www-form-urlencoded" }, body: "decision=approve" });
  check("the person presses Approve", click.ok && /Approved/.test(await click.text()));
  const app1 = await callApply();
  check("the code from the preview works on the next request (campaign created, PAUSED)", applied.length === 1 && applied[0].status === "PAUSED" && applied[0].name === "ZZ APPLY", `${JSON.stringify(applied)} :: ${text(app1).slice(0, 1500)}`);
  const app2 = await (await rpc(t3.token, "tools/call", { name: "snap_create_campaign", arguments: { name: "ZZ APPLY", objective: "TRAFFIC", confirm: true, approval_token: tok } })).json();
  check("the same code cannot be used twice", applied.length === 1 && /already used|Nothing/i.test(text(app2)), `${applied.length} :: ${text(app2).slice(0, 300)}`);
  const bogus = await (await rpc(t3.token, "tools/call", { name: "snap_create_campaign", arguments: { name: "ZZ APPLY 2", objective: "TRAFFIC", confirm: true, approval_token: "apr_invented" } })).json();
  check("an invented code is refused and sends nothing", applied.length === 1 && /Unknown approval_token/.test(text(bogus)), text(bogus).slice(0, 200));
  const prevA = await (await rpc(t3.token, "tools/call", { name: "snap_create_campaign", arguments: { name: "ZZ OTHER", objective: "TRAFFIC" } })).json();
  const tokA = /"approval_token":\s*"([^"]+)"/.exec(text(prevA))?.[1];
  const wrongArgs = await (await rpc(t3.token, "tools/call", { name: "snap_create_campaign", arguments: { name: "ZZ DIFFERENT NAME", objective: "TRAFFIC", confirm: true, approval_token: tokA } })).json();
  check("a code cannot be used for different arguments", applied.length === 1 && /changed|not the same|Nothing was sent/i.test(text(wrongArgs)), text(wrongArgs).slice(0, 300));

  // The default choice (no approval page): creating something paused goes straight through.
  const before = applied.length;
  const dprev = JSON.parse(text(await (await rpc(w.token, "tools/call", { name: "snap_create_campaign", arguments: { name: "ZZ DEFAULT MODE", objective: "TRAFFIC" } })).json()));
  const dgo = await (await rpc(w.token, "tools/call", { name: "snap_create_campaign", arguments: { name: "ZZ DEFAULT MODE", objective: "TRAFFIC", confirm: true, approval_token: dprev.approval_token } })).json();
  check("default choice: no approval page, the change is applied after the preview", applied.length === before + 1 && applied[before].status === "PAUSED" && !/approval_link/.test(text(dgo)), `${applied.length - before} :: ${text(dgo).slice(0, 300)}`);
  check("the sign-in page has Allow changes ticked by default, so people can launch from the start", /name="write" value="1" checked/.test(w.html));
  check("the sign-in page offers the three choices for approval, with no page as the default", /name="approval" value="none" checked/.test(w.html) && /value="all"/.test(w.html) && /value="none"/.test(w.html));
  const dis0 = await (await rpc(w.token, "tools/call", { name: "snap_disconnect", arguments: {} })).json();
  check("disconnect asks for confirm first", /confirm=true/.test(text(dis0)));
  const dis = await (await rpc(w.token, "tools/call", { name: "snap_disconnect", arguments: { confirm: true } })).json();
  check("disconnect deletes the connection", /Deleted/.test(text(dis)));
  const after = await rpc(w.token, "tools/list", {});
  check("after disconnect the old token no longer reaches Snapchat", after.status === 401, String(after.status));
  // Limits come last, because they deliberately lock things for a while.
  let tooMany = 0, retryHeader = null;
  for (let i = 0; i < 100; i++) {
    const r = await rpc(f4.token, "tools/list", {}, 100 + i);
    if (r.status === 429) { tooMany++; retryHeader ??= r.headers.get("retry-after"); await r.text(); } else await r.text();
  }
  check("one person's tool calls are limited per minute (429 with Retry-After)", tooMany > 0 && Number(retryHeader) >= 1, `${tooMany} refused, retry-after ${retryHeader}`);
  const other = await rpc(t3.token, "tools/list", {}, 500);
  check("the limit is per person: someone else is not affected", other.status === 200, String(other.status));
  let regRefused = 0, regRetry = null;
  for (let i = 0; i < 40; i++) {
    const r = await fetch(W + "/register", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ redirect_uris: ["http://localhost:9999/cb"], client_name: "flood", token_endpoint_auth_method: "none", grant_types: ["authorization_code"], response_types: ["code"] }) });
    if (r.status === 429) { regRefused++; regRetry ??= r.headers.get("retry-after"); }
    await r.text();
  }
  check("a flood of app registrations from one address is refused (429)", regRefused > 0 && Number(regRetry) >= 1, `${regRefused} refused`);
} catch (e) {
  fail++; console.log("ERROR", e.stack ?? e);
} finally {
  console.log(`\n${pass} passed, ${fail} failed`);
  if (fail) console.log("--- worker log tail ---\n" + log.split("\n").slice(-25).join("\n"));
  stop();
  process.exit(fail ? 1 : 0);
}
