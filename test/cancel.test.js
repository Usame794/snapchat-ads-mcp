import test from "node:test";
import assert from "node:assert/strict";
import { SnapClient } from "../src/snap.js";
import { runWithZone } from "../src/zone.js";

const env = { SNAP_CLIENT_ID: "id", SNAP_CLIENT_SECRET: "s", SNAP_REFRESH_TOKEN: "refresh-0000000000" };
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json" } });

test("cancel: a stopped call sends no more requests and is not retried", async () => {
  const ac = new AbortController();
  let reads = 0;
  const fetchImpl = async (url, opts) => {
    if (String(url).includes("access_token")) return json({ access_token: "t", expires_in: 3600 });
    reads++;
    ac.abort();
    if (opts.signal.aborted) throw Object.assign(new Error("The operation was aborted"), { name: "AbortError" });
    return json({ request_status: "SUCCESS" });
  };
  const c = new SnapClient({ env: { ...env }, fetchImpl, sleep: async () => {} });
  await assert.rejects(runWithZone(() => c.request("GET", "/adaccounts/a/campaigns"), ac.signal), /Cancelled/);
  assert.equal(reads, 1, "no retry after stop");
  await assert.rejects(runWithZone(() => c.request("GET", "/adaccounts/a/stats"), ac.signal), /Cancelled/);
  assert.equal(reads, 1, "nothing is sent once the call is stopped");
});

test("cancel: a write that was stopped says the outcome is unknown", async () => {
  const ac = new AbortController();
  const fetchImpl = async (url) => {
    if (String(url).includes("access_token")) return json({ access_token: "t", expires_in: 3600 });
    ac.abort();
    throw Object.assign(new Error("The operation was aborted"), { name: "AbortError" });
  };
  const c = new SnapClient({ env: { ...env }, fetchImpl, sleep: async () => {} });
  await assert.rejects(runWithZone(() => c.request("POST", "/adaccounts/a/campaigns", { body: {} }), ac.signal), /OUTCOME UNKNOWN/);
});

test("cancel: calls that were not stopped are unaffected, and other calls keep their own signal", async () => {
  const stopped = new AbortController();
  stopped.abort();
  const fetchImpl = async (url) => (String(url).includes("access_token") ? json({ access_token: "t", expires_in: 3600 }) : json({ request_status: "SUCCESS", campaigns: [] }));
  const c = new SnapClient({ env: { ...env }, fetchImpl, sleep: async () => {} });
  const [a, b] = await Promise.allSettled([runWithZone(() => c.request("GET", "/adaccounts/a/campaigns"), stopped.signal), runWithZone(() => c.request("GET", "/adaccounts/a/campaigns"), null)]);
  assert.equal(a.status, "rejected");
  assert.equal(b.status, "fulfilled");
});
