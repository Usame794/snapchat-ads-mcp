import test from "node:test";
import assert from "node:assert/strict";
import { check, limitFor } from "../remote/limits.js";

test("rate limit window: allows up to the limit, then refuses with a wait time, then recovers", () => {
  const hits = [];
  for (let i = 0; i < 5; i++) assert.equal(check(hits, 5, 60_000, 1_000 + i).allowed, true);
  const no = check(hits, 5, 60_000, 2_000);
  assert.equal(no.allowed, false);
  assert.ok(no.retryAfter >= 1 && no.retryAfter <= 60);
  assert.equal(hits.length, 5, "a refused call is not counted");
  assert.equal(check(hits, 5, 60_000, 62_000).allowed, true, "recovers once the window has passed");
});

test("rate limit rules: registrations are limited hardest, sign-in paths moderately, tool calls are not an address rule", () => {
  assert.deepEqual(limitFor("/register", {}), { bucket: "register", limit: 10, windowMs: 3_600_000 });
  assert.equal(limitFor("/token", {}).limit, 60);
  assert.equal(limitFor("/authorize", { RL_SIGNIN_PER_MIN: "5" }).limit, 5);
  assert.equal(limitFor("/callback", {}).bucket, "signin");
  assert.equal(limitFor("/mcp", {}), null);
  assert.equal(limitFor("/register", { RL_REGISTER_PER_HOUR: "garbage" }).limit, 10, "a bad setting falls back to the default");
});

test("limits: the paid-plan switch raises the sign-in and registration defaults, and explicit settings still win", async () => {
  const { limitFor } = await import("../remote/limits.js");
  assert.equal(limitFor("/authorize", {}).limit, 60);
  assert.equal(limitFor("/authorize", { PAID_PLAN: "1" }).limit, 240);
  assert.equal(limitFor("/register", {}).limit, 10);
  assert.equal(limitFor("/register", { PAID_PLAN: "1" }).limit, 60);
  assert.equal(limitFor("/authorize", { PAID_PLAN: "1", RL_SIGNIN_PER_MIN: "5" }).limit, 5);
});
