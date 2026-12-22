// The hosted address works with or without /mcp for MCP clients, and a browser still gets the home page at "/".
import test from "node:test";
import assert from "node:assert/strict";
import { aliasMcpRoot, isMcpRequestAtRoot } from "../remote/endpoint.js";

const req = (method, path, accept) => new Request(`https://example.workers.dev${path}`, { method, headers: accept ? { accept } : {}, ...(method === "POST" ? { body: "{}" } : {}) });

test("MCP requests at the root are sent to /mcp", () => {
  assert.equal(new URL(aliasMcpRoot(req("POST", "/", "application/json, text/event-stream")).url).pathname, "/mcp");
  assert.equal(new URL(aliasMcpRoot(req("DELETE", "/")).url).pathname, "/mcp");
  assert.equal(new URL(aliasMcpRoot(req("GET", "/", "text/event-stream")).url).pathname, "/mcp");
});

test("a browser visit and every other path are left alone", () => {
  assert.equal(isMcpRequestAtRoot("GET", "/", "text/html,application/xhtml+xml"), false);
  assert.equal(isMcpRequestAtRoot("GET", "/", ""), false);
  for (const p of ["/mcp", "/authorize", "/token", "/register", "/callback", "/privacy", "/.well-known/oauth-protected-resource"]) {
    const r = req("POST", p);
    assert.equal(aliasMcpRoot(r), r, p);
  }
});

test("the body and headers survive the rewrite", async () => {
  const r = new Request("https://example.workers.dev/", { method: "POST", headers: { authorization: "Bearer x", "content-type": "application/json" }, body: '{"a":1}' });
  const out = aliasMcpRoot(r);
  assert.equal(out.headers.get("authorization"), "Bearer x");
  assert.equal(await out.text(), '{"a":1}');
});
