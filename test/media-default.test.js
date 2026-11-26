import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { loadPolicy } from "../src/policy.js";
import { ROOT } from "../src/env.js";

test("SNAP_MEDIA_DIR=any switches the folder rule off; another folder must be absolute", () => {
  assert.equal(loadPolicy({ SNAP_MEDIA_DIR: "any" }).mediaDir, null);
  assert.equal(loadPolicy({ SNAP_MEDIA_DIR: "ANY" }).mediaDir, null);
  assert.throws(() => loadPolicy({ SNAP_MEDIA_DIR: "relative" }), /absolute/);
});

test("by default the server reads local files only from ~/SnapAds (created at start)", async () => {
  const home = mkdtempSync(join(tmpdir(), "snap-home-"));
  const outside = join(mkdtempSync(join(tmpdir(), "snap-out-")), "secret.png");
  writeFileSync(outside, "x");
  const transport = new StdioClientTransport({ command: "node", args: ["src/index.js"], cwd: ROOT, env: { PATH: process.env.PATH, HOME: home, USERPROFILE: home, SNAP_ENV_FILE: "/nonexistent/snap-test.env", SNAP_MAX_DAILY_BUDGET: "500", SNAP_READ_ONLY: "false", SNAP_TOOLSETS: "all" } });
  const client = new Client({ name: "test", version: "1" });
  await client.connect(transport);
  try {
    assert.ok(existsSync(join(home, "SnapAds")), "the default folder is created");
    const r = await client.callTool({ name: "snap_upload_media", arguments: { file_path: outside, name: "x", confirm: false } });
    assert.match(JSON.stringify(r), /outside the upload folder/);
  } finally {
    await client.close();
  }
});
