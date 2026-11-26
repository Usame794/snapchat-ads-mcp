import test from "node:test";
import assert from "node:assert/strict";
import { SnapClient } from "../src/snap.js";

const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json" } });
const env = { SNAP_CLIENT_ID: "id", SNAP_CLIENT_SECRET: "s", SNAP_REFRESH_TOKEN: "refresh-0000000000" };

test("token refresh: requests made at the same time share one refresh", async () => {
  let refreshes = 0;
  const fetchImpl = async (url) => {
    if (String(url).includes("access_token")) { refreshes++; await new Promise((r) => setTimeout(r, 20)); return json({ access_token: "t", expires_in: 3600, refresh_token: `rotated-${refreshes}-0000000` }); }
    return json({ request_status: "SUCCESS", campaigns: [] });
  };
  const c = new SnapClient({ env: { ...env }, fetchImpl, sleep: async () => {} });
  await Promise.all([1, 2, 3, 4, 5].map(() => c.request("GET", "/adaccounts/a/campaigns")));
  assert.equal(refreshes, 1);
  assert.equal(c.env.SNAP_REFRESH_TOKEN, "rotated-1-0000000");
});

test("token refresh: a failed refresh does not leave later requests stuck, and the next call tries again", async () => {
  let n = 0;
  const fetchImpl = async (url) => {
    if (String(url).includes("access_token")) { n++; return n === 1 ? json({ error: "invalid_grant" }, 400) : json({ access_token: "t", expires_in: 3600 }); }
    return json({ request_status: "SUCCESS", campaigns: [] });
  };
  const c = new SnapClient({ env: { ...env }, fetchImpl, sleep: async () => {} });
  await assert.rejects(c.request("GET", "/adaccounts/a/campaigns"), /refresh failed/);
  await c.request("GET", "/adaccounts/a/campaigns");
  assert.equal(n, 2);
});

test("retries: the token refresh is retried on a server error; a Conversions API test POST (token in its address) is not", async () => {
  let refresh = 0;
  let capi = 0;
  const fetchImpl = async (url, opts) => {
    const u = String(url);
    if (u.startsWith("https://accounts.snapchat.com")) { refresh++; return refresh === 1 ? json({}, 503) : json({ access_token: "t", expires_in: 3600 }); }
    if (u.startsWith("https://tr.snapchat.com")) { capi++; return json({ status: "ERROR" }, 503); }
    return json({});
  };
  const c = new SnapClient({ env: { ...env }, fetchImpl, sleep: async () => {} });
  await c.requestTr("POST", "/v2/conversion/validate", { body: { x: 1 } });
  assert.equal(refresh, 2, "the refresh was repeated once");
  assert.equal(capi, 1, "the test event was sent once");
});
