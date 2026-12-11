import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { BRAND, LOGO_SVG, WEBSITE } from "../src/brand.js";

test("brand: the icon in the code is the icon file, and it is a safe plain SVG", () => {
  assert.equal(LOGO_SVG.trim(), readFileSync(new URL("../assets/logo.svg", import.meta.url), "utf8").trim());
  assert.ok(!/<script|onload|href=|xlink|<image/i.test(LOGO_SVG));
  assert.match(BRAND.icons[0].src, /^data:image\/svg\+xml;base64,/);
});

test("brand: the server introduces itself with a title, description, website and icon", async () => {
  const t = new StdioClientTransport({ command: "node", args: ["src/index.js"], env: { ...process.env, SNAP_ENV_FILE: "/nonexistent" }, stderr: "ignore" });
  const c = new Client({ name: "t", version: "1" }, { capabilities: {} });
  await c.connect(t);
  const info = c.getServerVersion();
  await c.close();
  assert.equal(info.name, "ads-mcp-for-snapchat");
  assert.equal(info.title, "MCP for Snapchat Ads");
  assert.equal(info.websiteUrl, WEBSITE);
  assert.ok(info.description.length > 40 && info.icons?.length === 1);
});

test("the PNG icon served by the hosted connector is assets/icon-192.png", async () => {
  const { ICON_PNG_BASE64 } = await import("../src/brand-png.js");
  assert.equal(ICON_PNG_BASE64, readFileSync(new URL("../assets/icon-192.png", import.meta.url)).toString("base64"));
  assert.equal(Buffer.from(ICON_PNG_BASE64, "base64").subarray(1, 4).toString(), "PNG");
});
