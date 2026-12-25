// Documentation stays true: every tool and every setting in the code is described in the README.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { ROOT } from "../src/env.js";
import { setup } from "./helpers/harness.js";

const read = (f) => readFileSync(join(ROOT, f), "utf8");
// The README is the front page; the full reference (every tool, every setting) lives in docs/.
const readAllDocs = () => ["README.md", ...readdirSync(join(ROOT, "docs")).filter((f) => f.endsWith(".md")).map((f) => `docs/${f}`)].map(read).join("\n");

test("every tool is described in the README, and the README states the right tool count", async () => {
  const t = await setup();
  const names = (await t.client.listTools()).tools.map((x) => x.name);
  await t.close();
  const readme = readAllDocs();
  assert.deepEqual(names.filter((n) => !readme.includes(`\`${n}\``)), [], "add the tool to the tools table in docs/tools.md");
  assert.match(read("ARCHITECTURE.md"), new RegExp(`${names.length} tools`), "ARCHITECTURE.md has the current tool count");
});

test("every SNAP_ setting the code reads is documented in the README or .env.example", () => {
  // The tools live in src/tools.js and one file per area in src/tools/; read them all.
  const toolFiles = readdirSync(new URL("../src/tools/", import.meta.url)).filter((f) => f.endsWith(".js")).map((f) => `tools/${f}`);
  const code = ["policy.js", "tools.js", ...toolFiles, "env.js", "index.js", "portfolio.js", "snap.js", "setup.js", "cli.js", "broker.js"].map((f) => read(`src/${f}`)).join("\n");
  const used = new Set([...code.matchAll(/\b(SNAP_[A-Z0-9_]+)\b/g)].map((m) => m[1]));
  const docs = `${readAllDocs()}\n${read(".env.example")}`;
  const internal = ["SNAP_ENV_FILE", "SNAP_HOME", "SNAP_LOG_FILE"]; // documented in their own sections; checked below
  const missing = [...used].filter((k) => !docs.includes(k));
  assert.deepEqual(missing, [], "document the setting in README.md or .env.example");
  for (const k of internal) assert.ok(docs.includes(k), k);
});

test("SECURITY.md lists the outside addresses the server contacts", () => {
  const sec = read("SECURITY.md");
  for (const host of ["adsapi.snapchat.com", "accounts.snapchat.com", "tr.snapchat.com", "businessapi.snapchat.com"]) assert.ok(sec.includes(host), host);
  const code = ["snap.js", "intel.js", "checks.js", "oauth.js", "broker.js"].map((f) => read(`src/${f}`)).join("\n");
  const hosts = new Set([...code.matchAll(/https:\/\/([a-z0-9.-]+\.[a-z]{2,})/g)].map((m) => m[1]));
  const allowed = ["adsapi.snapchat.com", "accounts.snapchat.com", "tr.snapchat.com", "businessapi.snapchat.com", "ad-preview.snapchat.com", "ads-interfaces.sc-cdn.net", "snap.com", "developers.snap.com"];
  assert.deepEqual([...hosts].filter((h) => !allowed.includes(h) && !h.endsWith("example.com") && !h.endsWith("example")), [], "a new outside address must be reviewed and added to SECURITY.md");
});

test("the README's tools-at-a-glance section lists every tool the server offers", async () => {
  const t = await setup();
  const names = (await t.client.listTools()).tools.map((x) => x.name);
  await t.close();
  const readme = read("README.md");
  const start = readme.indexOf("## What it can do");
  const section = readme.slice(start, readme.indexOf("\n## ", start + 1));
  assert.deepEqual(names.filter((n) => !section.includes(`\`${n}\``)), [], "add the tool to a row of the README's tools at a glance");
});
