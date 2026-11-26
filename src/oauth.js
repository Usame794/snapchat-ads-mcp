import { matchesAll, normalize } from "./find.js";
// Connecting an ad account: the authorization link, reading the code back, exchanging it for a refresh token, and listing the
// ad accounts the login can see. Shared by the `setup` command and the in-chat snap_connect tools.
import { randomBytes } from "node:crypto";

export const AUTHORIZE_URL = "https://accounts.snapchat.com/login/oauth2/authorize";
export const TOKEN_URL = "https://accounts.snapchat.com/login/oauth2/access_token";
export const DEFAULT_REDIRECT = "https://127.0.0.1/callback";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const newState = () => `ads-mcp-${randomBytes(9).toString("base64url")}`;
export const looksLikeClientId = (text) => UUID.test(String(text).trim());

export const MARKETING_SCOPE = "snapchat-marketing-api";
export const PROFILE_SCOPE = "snapchat-profile-api";
// The Public Profile API needs its own scope. It is opt-in (SNAP_PROFILE_SCOPE=1) because Snap only grants it to OAuth apps that were
// approved for it; asking for it from an app that was not would make the whole login fail.
export const scopeFor = (env = {}) => (String(env.SNAP_PROFILE_SCOPE ?? "") === "1" ? `${MARKETING_SCOPE} ${PROFILE_SCOPE}` : MARKETING_SCOPE);

export function authorizeUrl({ clientId, redirectUri = DEFAULT_REDIRECT, state, scope = MARKETING_SCOPE }) {
  if (!looksLikeClientId(clientId)) throw new Error("The Client ID should look like xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx (from Business Details > OAuth Apps).");
  const u = new URL(AUTHORIZE_URL);
  u.search = new URLSearchParams({ response_type: "code", client_id: clientId.trim(), redirect_uri: redirectUri, scope, state }).toString();
  return u.toString();
}

// Accepts the whole address the browser landed on (preferred: the state is checked) or just the code.
export function extractCode(input, expectedState) {
  const text = String(input ?? "").trim();
  if (!text) throw new Error("Nothing was pasted. Paste the whole address from the browser's address bar after approving.");
  if (/^https?:\/\//i.test(text)) {
    const url = new URL(text);
    const error = url.searchParams.get("error");
    if (error) throw new Error(`Snap refused the authorization: ${url.searchParams.get("error_description") || error}.`);
    const code = url.searchParams.get("code");
    if (!code) throw new Error("That address has no code in it. Approve in the browser first, then copy the address it lands on.");
    const state = url.searchParams.get("state");
    if (expectedState && state !== expectedState) throw new Error("That address belongs to a different authorization attempt. Use the newest link.");
    return code;
  }
  if (!/^[A-Za-z0-9._~+\/=-]{10,}$/.test(text)) throw new Error("That does not look like a code. Paste the whole address from the browser instead.");
  return text;
}

export async function exchangeCode({ clientId, clientSecret, redirectUri = DEFAULT_REDIRECT, code, fetchImpl = fetch }) {
  const res = await fetchImpl(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "authorization_code", code, redirect_uri: redirectUri, client_id: clientId, client_secret: clientSecret }),
    signal: AbortSignal.timeout(30_000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.refresh_token) {
    const why = data.error_description || data.error || "no detail";
    const hint = /client/i.test(why) ? " Check that the Client ID and secret come from the same OAuth app." : " The code is single-use and expires after a few minutes: open the link again and paste the new address.";
    throw new Error(`Snap did not accept the code (${res.status}: ${why}).${hint}`);
  }
  return data.refresh_token;
}

// Every ad account the authorized login can see, across its organizations.
// Choose an ad account by id, or by name (every word typed must appear in the name; an exact name wins). One match is chosen; several are
// returned as candidates for the person to pick; none means nothing matched.
export function pickAccount(accounts, { id, name } = {}) {
  if (id) {
    const hit = accounts.find((a) => a.id === id);
    return hit ? { chosen: hit } : { none: true };
  }
  const q = normalize(name);
  if (!q) return { none: true };
  const exact = accounts.filter((a) => normalize(a.name) === q);
  if (exact.length === 1) return { chosen: exact[0] };
  const words = q.split(" ");
  const hits = accounts.filter((a) => matchesAll(a.name, words));
  if (hits.length === 1) return { chosen: hits[0] };
  return hits.length ? { candidates: hits } : { none: true };
}

export async function listAdAccounts(client) {
  const data = await client.request("GET", "/me/organizations", { query: { with_ad_accounts: "true" } });
  const rows = [];
  for (const wrap of data.organizations ?? []) {
    const org = wrap.organization ?? wrap;
    for (const a of org.ad_accounts ?? []) rows.push({ id: a.id, name: a.name, status: a.status, currency: a.currency, organization: org.name });
  }
  return rows.sort((x, y) => String(x.organization).localeCompare(String(y.organization)) || String(x.name).localeCompare(String(y.name)));
}
