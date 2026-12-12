#!/usr/bin/env node
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { BRAND } from "./brand.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { loadEnv, setEnvValue } from "./env.js";
import { loadPolicy } from "./policy.js";
import { SnapClient } from "./snap.js";
import { registerTools } from "./tools.js";
import { INSTRUCTIONS } from "./instructions.js";
import { mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

// A Claude Desktop extension passes optional settings the person left empty as unreplaced "${user_config.x}" text on some
// versions. Treat those as unset, so an empty optional setting can never stop the server or become a real value.
for (const [k, v] of Object.entries(process.env)) if (k.startsWith("SNAP_") && /^\$\{user_config\.[a-z_]+\}$/.test(v ?? "")) delete process.env[k];
loadEnv();
// The Desktop extension offers "core" when its Tool set setting is empty or was never saved (an upgraded install has no value for a
// setting added later). A real value, including "all", always wins.
if (!process.env.SNAP_TOOLSETS && process.env.SNAP_TOOLSETS_DEFAULT) process.env.SNAP_TOOLSETS = process.env.SNAP_TOOLSETS_DEFAULT;
// Local files are only read from one folder (~/SnapAds by default), so an instruction hidden in an ad name or a web page cannot make
// the server read some other file. SNAP_MEDIA_DIR=any switches this off; any other absolute path replaces the folder.
if (!String(process.env.SNAP_MEDIA_DIR ?? "").trim()) {
  const dir = join(homedir(), "SnapAds");
  try { mkdirSync(dir, { recursive: true }); } catch { /* the upload tools say so if it cannot be used */ }
  process.env.SNAP_MEDIA_DIR = dir;
}
let policy;
try {
  // Safety settings are validated before anything else. An invalid value stops the server instead of disabling a limit.
  policy = loadPolicy(process.env);
} catch (e) {
  process.stderr.write(`[ads-mcp-for-snapchat] ${e.message}\n`);
  process.exit(1);
}
// Snapshot of the non-secret settings taken at startup. Later edits to .env do not change limits or the target account.
const settings = { ...process.env };
const server = new McpServer({ name: "ads-mcp-for-snapchat", version: "0.11.26", ...BRAND }, { instructions: INSTRUCTIONS });
// Only the OAuth credentials are re-read from .env when a token is needed, so replacing them does not require a restart.
const client = new SnapClient({ beforeToken: () => loadEnv(undefined, { override: true }), onNewRefreshToken: (t) => setEnvValue("SNAP_REFRESH_TOKEN", t), timeoutMs: policy.httpTimeoutMs });
registerTools(server, client, settings);
// One line in the app's log: which app connected and whether it says it can show cards. This is how we find out why a card does not appear.
server.server.oninitialized = () => {
  const info = server.server.getClientVersion() ?? {};
  const ext = server.server.getClientCapabilities()?.extensions ?? {};
  const ui = ext["io.modelcontextprotocol/ui"];
  console.error(`[ads-mcp-for-snapchat] client=${info.name ?? "?"} ${info.version ?? ""} cards=${ui ? `yes (${(ui.mimeTypes ?? []).join(",")})` : "no"} extensions=${Object.keys(ext).join(",") || "none"}`);
};
await server.connect(new StdioServerTransport());
