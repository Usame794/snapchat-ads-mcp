// Weekly check of the PUBLIC side of the project, with no secrets: is the hosted connector answering, does it still speak OAuth the way
// AI apps expect, and is the version on npm the one in this repository? Exit code 1 when something is wrong (the weekly workflow then fails
// and GitHub tells the maintainer). Usage: node scripts/live-health.js [https://connector-address]
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

export const DEFAULT_BASE = "https://ads-mcp-remote.ads-mcp.workers.dev";

export async function runChecks({ base = DEFAULT_BASE, fetchImpl = fetch, version, log = console.log } = {}) {
  const url = (p) => `${String(base).replace(/\/+$/, "")}${p}`;
  const get = async (p, init) => {
    const res = await fetchImpl(url(p), { redirect: "manual", signal: AbortSignal.timeout(20_000), ...init });
    return { res, text: await res.text().catch(() => "") };
  };
  const checks = [
    ["the connector's home page answers", async () => {
      const { res, text } = await get("/");
      if (res.status !== 200) throw new Error(`HTTP ${res.status}`);
      if (!/(MCP for Snapchat Ads|Ads MCP for Snapchat)/.test(text)) throw new Error("the page does not look like the connector");
    }],
    ["sign-in discovery lists the endpoints AI apps need", async () => {
      const { res, text } = await get("/.well-known/oauth-authorization-server");
      if (res.status !== 200) throw new Error(`HTTP ${res.status}`);
      const m = JSON.parse(text);
      for (const k of ["authorization_endpoint", "token_endpoint", "registration_endpoint"]) if (!m[k]) throw new Error(`${k} is missing`);
    }],
    ["the MCP address refuses a caller without a sign-in", async () => {
      const { res } = await get("/mcp", { method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }) });
      if (res.status !== 401) throw new Error(`expected HTTP 401, got ${res.status}`);
    }],
    ["the privacy and terms pages are served", async () => {
      for (const p of ["/privacy", "/terms"]) {
        const { res } = await get(p);
        if (res.status !== 200) throw new Error(`${p}: HTTP ${res.status}`);
      }
    }],
  ];
  if (version) {
    checks.push([`npm shows version ${version}`, async () => {
      const res = await fetchImpl("https://registry.npmjs.org/ads-mcp-for-snapchat/latest", { signal: AbortSignal.timeout(20_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const latest = (await res.json()).version;
      if (latest !== version) throw new Error(`npm has ${latest}, this repository is at ${version}`);
    }]);
  }
  const results = [];
  for (const [name, fn] of checks) {
    try {
      await fn();
      results.push({ name, ok: true });
      log(`PASS  ${name}`);
    } catch (e) {
      results.push({ name, ok: false, error: String(e?.message ?? e).slice(0, 200) });
      log(`FAIL  ${name}: ${String(e?.message ?? e).slice(0, 200)}`);
    }
  }
  const failed = results.filter((r) => !r.ok).length;
  log(failed ? `${failed} of ${results.length} checks failed.` : `All ${results.length} checks passed.`);
  return { results, failed };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const root = join(dirname(fileURLToPath(import.meta.url)), "..");
  const version = JSON.parse(readFileSync(join(root, "package.json"), "utf8")).version;
  const { failed } = await runChecks({ base: process.argv[2] || DEFAULT_BASE, version });
  process.exitCode = failed ? 1 : 0;
}
