// Talking to Snapchat for sign-in. All calls go through upstreamFetch so a local test can point them at a fake Snapchat.
export const SNAP = {
  authorize: "https://accounts.snapchat.com/login/oauth2/authorize",
  token: "https://accounts.snapchat.com/login/oauth2/access_token",
  me: "https://adsapi.snapchat.com/v1/me",
  orgs: "https://adsapi.snapchat.com/v1/me/organizations?with_ad_accounts=true",
};

const FAKE_HOSTS = new Set(["accounts.snapchat.com", "adsapi.snapchat.com"]);

// DEV_FAKE_SNAP_URL exists only for the local test setup. It is honoured only when this Worker's own address is a local one, so a
// setting left on a deployed Worker can never send the Snapchat client secret and sign-in codes to another server.
const isLocal = (env) => /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:|\/|$)/.test(String(env.PUBLIC_URL ?? ""));
export const fakeSnapUrl = (env) => (env.DEV_FAKE_SNAP_URL && isLocal(env) ? env.DEV_FAKE_SNAP_URL : null);

export function upstreamFetch(env) {
  // Always an arrow: Workers throw "Illegal invocation" when the bare global fetch is called as a method (SnapClient does that).
  if (!fakeSnapUrl(env)) return (url, init) => fetch(url, init);
  const base = new URL(fakeSnapUrl(env));
  return (url, init) => {
    const u = new URL(url);
    if (!FAKE_HOSTS.has(u.hostname)) throw new Error(`Unexpected upstream host ${u.hostname}`);
    u.protocol = base.protocol;
    u.host = base.host;
    return fetch(u, init);
  };
}

export function snapAuthorizeUrl(env, params) {
  const u = new URL(SNAP.authorize);
  if (fakeSnapUrl(env)) {
    const base = new URL(fakeSnapUrl(env));
    u.protocol = base.protocol;
    u.host = base.host;
  }
  u.search = new URLSearchParams({ response_type: "code", scope: String(env.SNAP_PROFILE_SCOPE ?? "") === "1" ? "snapchat-marketing-api snapchat-profile-api" : "snapchat-marketing-api", ...params }).toString();
  return u.toString();
}

export async function exchangeCode(env, code, redirectUri) {
  const res = await upstreamFetch(env)(SNAP.token, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "authorization_code", code, redirect_uri: redirectUri, client_id: env.SNAP_CLIENT_ID, client_secret: env.SNAP_CLIENT_SECRET }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.access_token || !data.refresh_token) throw new Error(`Snapchat did not accept the sign-in (${res.status})`);
  return { accessToken: data.access_token, refreshToken: data.refresh_token };
}

// Who signed in, and which ad accounts they can reach.
export async function loadIdentity(env, accessToken) {
  const f = upstreamFetch(env);
  const headers = { Authorization: `Bearer ${accessToken}` };
  const meRes = await f(SNAP.me, { headers });
  const me = await meRes.json().catch(() => ({}));
  const memberId = me?.me?.id;
  if (!meRes.ok || !memberId) throw new Error(`Snapchat did not say who signed in (${meRes.status})`);
  let adAccounts = [];
  try {
    const orgRes = await f(SNAP.orgs, { headers });
    const orgs = await orgRes.json().catch(() => ({}));
    for (const o of orgs?.organizations ?? []) for (const a of o?.organization?.ad_accounts ?? []) if (a?.id) adAccounts.push({ id: a.id, name: a.name ?? "" });
  } catch {
    adAccounts = [];
  }
  return { memberId, adAccounts };
}
