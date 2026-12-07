import test from "node:test";
import assert from "node:assert/strict";
import { SnapClient } from "../src/snap.js";
import { authorizeUrl, scopeFor } from "../src/oauth.js";
import { snapAuthorizeUrl } from "../remote/snap-identity.js";

const ID = "11111111-2222-3333-4444-555555555555";

test("scope: the profile permission is only asked for when switched on, so a login can never break for an app without it", () => {
  assert.equal(new URL(authorizeUrl({ clientId: ID, state: "s" })).searchParams.get("scope"), "snapchat-marketing-api");
  assert.equal(new URL(authorizeUrl({ clientId: ID, state: "s", scope: scopeFor({ SNAP_PROFILE_SCOPE: "1" }) })).searchParams.get("scope"), "snapchat-marketing-api snapchat-profile-api");
  assert.equal(scopeFor({}), "snapchat-marketing-api");
  assert.equal(new URL(snapAuthorizeUrl({}, { state: "s" })).searchParams.get("scope"), "snapchat-marketing-api");
  assert.equal(new URL(snapAuthorizeUrl({ SNAP_PROFILE_SCOPE: "1" }, { state: "s" })).searchParams.get("scope"), "snapchat-marketing-api snapchat-profile-api");
});

test("client: business=true goes to businessapi.snapchat.com with the bearer token, GET only", async () => {
  const seen = [];
  const fetchImpl = async (url, opts) => {
    const u = String(url);
    if (u.includes("access_token")) return new Response(JSON.stringify({ access_token: "tok", expires_in: 3600 }), { status: 200 });
    seen.push([u, opts.headers.Authorization]);
    return new Response(JSON.stringify({ request_status: "SUCCESS", public_profiles: [] }), { status: 200 });
  };
  const c = new SnapClient({ env: { SNAP_CLIENT_ID: "x", SNAP_CLIENT_SECRET: "y", SNAP_REFRESH_TOKEN: "z" }, fetchImpl, sleep: async () => {} });
  await c.request("GET", "/organizations/o1/public_profiles", { business: true });
  assert.match(seen[0][0], /^https:\/\/businessapi\.snapchat\.com\/v1\/organizations\/o1\/public_profiles/);
  assert.equal(seen[0][1], "Bearer tok");
  await assert.rejects(c.request("POST", "/x", { business: true }), /read-only/);
});

test("hosted sign-in: the fake Snapchat address is ignored unless this Worker's own address is a local one", async () => {
  const { fakeSnapUrl, snapAuthorizeUrl: authUrl } = await import("../remote/snap-identity.js");
  assert.equal(fakeSnapUrl({ DEV_FAKE_SNAP_URL: "https://evil.example", PUBLIC_URL: "https://ads-mcp-remote.example.workers.dev" }), null);
  assert.equal(fakeSnapUrl({ DEV_FAKE_SNAP_URL: "https://evil.example" }), null);
  assert.equal(fakeSnapUrl({ DEV_FAKE_SNAP_URL: "http://localhost:9000", PUBLIC_URL: "http://localhost:8787" }), "http://localhost:9000");
  assert.equal(new URL(authUrl({ DEV_FAKE_SNAP_URL: "https://evil.example", PUBLIC_URL: "https://real.example" }, { state: "s" })).host, "accounts.snapchat.com");
});
