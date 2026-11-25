import test from "node:test";
import assert from "node:assert/strict";
import { memberAccess, everyoneAllowed, writesDisabled } from "../remote/access.js";

test("access: a listed member is allowed, others are not approved, separators are flexible", () => {
  const env = { ALLOWED_MEMBERS: "aaa;bbb, ccc" };
  assert.deepEqual(memberAccess(env, "bbb"), { allowed: true });
  assert.deepEqual(memberAccess(env, "ccc"), { allowed: true });
  assert.deepEqual(memberAccess(env, "zzz"), { allowed: false, reason: "not_approved" });
  assert.deepEqual(memberAccess({}, "aaa"), { allowed: false, reason: "not_approved" }, "nothing set means nobody");
});

test("access: * lets everyone in, and the blocked list still wins", () => {
  const open = { ALLOWED_MEMBERS: "*", BLOCKED_MEMBERS: "bad1 bad2" };
  assert.equal(everyoneAllowed(open), true);
  assert.deepEqual(memberAccess(open, "anyone"), { allowed: true });
  assert.deepEqual(memberAccess(open, "bad2"), { allowed: false, reason: "blocked" });
  assert.deepEqual(memberAccess({ ALLOWED_MEMBERS: "bad1", BLOCKED_MEMBERS: "bad1" }, "bad1"), { allowed: false, reason: "blocked" });
});

test("access: the emergency switch is on only for exactly 1", () => {
  assert.equal(writesDisabled({ HOSTED_READ_ONLY: "1" }), true);
  for (const v of [undefined, "", "0", "true", "yes"]) assert.equal(writesDisabled({ HOSTED_READ_ONLY: v }), false, String(v));
});
