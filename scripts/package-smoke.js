// Checks what a person really gets from npm: packs this folder, installs the tarball into an empty folder with only its own dependencies,
// starts the server over stdio (no credentials needed to list tools) and asks it for its tools. Fails if the package is missing a file,
// a dependency is not declared, or a tool has no title. Run it with: npm run smoke:package (needs network access to npm).
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const work = mkdtempSync(join(tmpdir(), "ads-mcp-package-"));
const run = (cmd, args, cwd) => execFileSync(cmd, args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
const fail = (msg) => { console.error(`FAIL: ${msg}`); process.exitCode = 1; };

try {
  run("npm", ["pack", "--pack-destination", work, "--silent"], root);
  const tarball = readdirSync(work).find((f) => f.endsWith(".tgz"));
  if (!tarball) throw new Error("npm pack produced no tarball");
  const app = join(work, "app");
  run("mkdir", ["-p", app], work);
  run("npm", ["init", "-y", "--silent"], app);
  run("npm", ["install", join(work, tarball), "--omit=dev", "--no-audit", "--no-fund", "--silent"], app);
  const pkgDir = join(app, "node_modules", "ads-mcp-for-snapchat");
  const sdk = (p) => import(pathToFileURL(join(app, "node_modules", "@modelcontextprotocol", "sdk", "dist", "esm", p)).href);
  const { Client } = await sdk("client/index.js");
  const { StdioClientTransport } = await sdk("client/stdio.js");
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [join(pkgDir, "src", "index.js")],
    cwd: app,
    env: { PATH: process.env.PATH ?? "", HOME: work, SNAP_ENV_FILE: join(work, "none", ".env") },
    stderr: "pipe",
  });
  let stderr = "";
  transport.stderr?.on("data", (d) => (stderr += d));
  const client = new Client({ name: "package-smoke", version: "1" });
  try {
    await client.connect(transport);
    const { tools } = await client.listTools();
    console.log(`installed ${tarball}: the server started and lists ${tools.length} tools`);
    if (tools.length < 90) fail(`expected at least 90 tools, got ${tools.length}`);
    const untitled = tools.filter((t) => !(t.title || t.annotations?.title)).map((t) => t.name);
    if (untitled.length) fail(`tools without a title: ${untitled.slice(0, 5).join(", ")}`);
    const unhinted = tools.filter((t) => t.annotations?.readOnlyHint === undefined && t.annotations?.destructiveHint === undefined).map((t) => t.name);
    if (unhinted.length) fail(`tools without a read-only or destructive hint: ${unhinted.slice(0, 5).join(", ")}`);
  } catch (e) {
    fail(`the installed package did not start: ${String(e.message).slice(0, 300)}\n${stderr.slice(0, 500)}`);
  } finally {
    await client.close().catch(() => {});
  }
} catch (e) {
  fail(String(e.stderr ?? e.message).slice(0, 600));
} finally {
  rmSync(work, { recursive: true, force: true });
}
