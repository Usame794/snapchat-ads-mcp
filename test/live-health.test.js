import test from "node:test";
import assert from "node:assert/strict";
import { runChecks } from "../scripts/live-health.js";

const reply = (status, body = "") => ({ status, ok: status < 300, text: async () => (typeof body === "string" ? body : JSON.stringify(body)), json: async () => (typeof body === "string" ? JSON.parse(body) : body) });
const healthy = async (url, init = {}) => {
  const u = new URL(url);
  if (u.hostname === "registry.npmjs.org") return reply(200, { version: "1.2.3" });
  if (u.pathname === "/") return reply(200, "<h1>MCP for Snapchat Ads</h1>");
  if (u.pathname === "/.well-known/oauth-authorization-server") return reply(200, { authorization_endpoint: "a", token_endpoint: "t", registration_endpoint: "r" });
  if (u.pathname === "/mcp") return reply(401, "no");
  return reply(200, "ok");
};

test("live health: a healthy connector passes every check", async () => {
  const { failed, results } = await runChecks({ base: "https://x.example", fetchImpl: healthy, version: "1.2.3", log: () => {} });
  assert.equal(failed, 0);
  assert.equal(results.length, 5);
});

test("live health: it reports a down page, missing sign-in discovery, an open MCP address and a stale npm version", async () => {
  const broken = async (url, init) => {
    const u = new URL(url);
    if (u.pathname === "/") return reply(503, "down");
    if (u.pathname === "/.well-known/oauth-authorization-server") return reply(200, { authorization_endpoint: "a" });
    if (u.pathname === "/mcp") return reply(200, "{}");
    return healthy(url, init);
  };
  const { failed, results } = await runChecks({ base: "https://x.example", fetchImpl: broken, version: "9.9.9", log: () => {} });
  assert.equal(failed, 4);
  assert.match(results.find((r) => /npm shows/.test(r.name)).error, /npm has 1\.2\.3/);
});

test("live health: a connection error is a failed check, not a crash", async () => {
  const { failed } = await runChecks({ base: "https://x.example", fetchImpl: async () => { throw new Error("connect ECONNREFUSED"); }, log: () => {} });
  assert.equal(failed, 4);
});
