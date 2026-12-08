// Very big accounts: Snap does not sort lists and one call reads a limited number of pages, so a new item can fall outside what was read.
import test from "node:test";
import assert from "node:assert/strict";
import { ACC, sampleWorld, setup } from "./helpers/harness.js";

const creatives = (n) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`cr${i}`, { id: `cr${i}`, name: `Creative ${i}`, ad_account_id: ACC, type: "SNAP_AD", render_type: "STATIC", status: "ACTIVE", created_at: `2026-01-${String((i % 28) + 1).padStart(2, "0")}T00:00:00Z`, updated_at: `2026-02-01T00:00:00Z` }]));

test("lists say they are incomplete, point to lookup by id, and max_pages reads deeper", async () => {
  const t = await setup({ world: sampleWorld({ creatives: creatives(9) }), env: {} });
  t.hooks.pageSize = 2; // two rows per page, so 9 creatives need 5 pages
  const shallow = await t.raw("snap_list_creatives", { max_pages: 2, limit: 50 });
  const text = JSON.stringify(shallow.content);
  assert.match(text, /INCOMPLETE/);
  assert.match(text, /snap_get_entity/);
  assert.match(text, /max_pages/);
  const deep = await t.raw("snap_list_creatives", { max_pages: 10, limit: 50, response_format: "concise" });
  assert.doesNotMatch(JSON.stringify(deep.content), /INCOMPLETE/);
  assert.equal(deep.structuredContent.items.length, 9, "reading deeper finds every creative");
  await t.close();
});

test("newest_first puts the most recently created items first", async () => {
  const t = await setup({ world: sampleWorld({ creatives: creatives(6) }), env: {} });
  const r = await t.raw("snap_list_creatives", { newest_first: true, limit: 3, response_format: "concise" });
  const rows = r.structuredContent.items;
  assert.equal(rows.length, 3);
  // created on the 28th of the month wraps, so the newest by date are cr5 (day 6), cr4, cr3
  assert.deepEqual(rows.map((x) => x.id), ["cr5", "cr4", "cr3"]);
  await t.close();
});

test("snap_get_entity reads one creative by its id", async () => {
  const t = await setup({ world: sampleWorld({ creatives: creatives(3) }), env: {} });
  const r = await t.call("snap_get_entity", { entity: "creative", id: "cr1" });
  assert.equal(r.data.id ?? r.data.creative?.id, "cr1", JSON.stringify(r).slice(0, 300));
  await t.close();
});
