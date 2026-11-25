import test from "node:test";
import assert from "node:assert/strict";
import { maskLogin, publicMe } from "../src/identity.js";
import { setup } from "./helpers/harness.js";

test("identity: only a masked label and the member status leave the server, never the email, username or ids", () => {
  const me = { id: "abc", email: "osama.person@gmail.com", display_name: "osama.person@gmail.com", snapchat_username: "someone94", organization_id: "org1", created_by_user: "u1", created_by_app_id: "app1", member_status: "MEMBER" };
  const out = publicMe(me);
  assert.deepEqual(Object.keys(out).sort(), ["member_status", "signed_in", "signed_in_as"]);
  assert.equal(out.signed_in_as, "o***@gmail.com");
  const text = JSON.stringify(out);
  for (const secret of ["osama.person", "someone94", "abc", "org1", "u1", "app1"]) assert.ok(!text.includes(secret), secret);
});

test("identity: a name without an email is masked too, and an empty profile is safe", () => {
  assert.equal(maskLogin({ display_name: "Tester" }), "T***");
  assert.equal(maskLogin({}), null);
  assert.equal(maskLogin(null), null);
  assert.deepEqual(publicMe(null), { signed_in: true, signed_in_as: null, member_status: null });
});

test("snap_ping returns the masked login only", async () => {
  const h = await setup();
  const r = await h.call("snap_ping", {});
  assert.deepEqual(Object.keys(r.data.me).sort(), ["member_status", "signed_in", "signed_in_as"]);
  assert.equal(r.data.me.signed_in_as, "T***");
});
