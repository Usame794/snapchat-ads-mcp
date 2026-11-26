import test from "node:test";
import assert from "node:assert/strict";
import { checkMediaUrl, describeMediaUrl, uploadMediaFromUrl } from "../src/media-url.js";

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 4, 5, 6]);
const MP4 = new Uint8Array([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, 1, 2, 3, 4]);
const resp = (bytes, type, extra = {}) => new Response(bytes, { headers: { "content-type": type, ...extra } });
function fakeClient() {
  const c = { created: [], uploads: [] };
  c.createEntity = async (kind, body) => { c.created.push({ kind, body }); return { id: "m1" }; };
  c.upload = async (path, form) => { c.uploads.push({ path, name: form.get("file").name, size: form.get("file").size }); };
  return c;
}

test("media link: only public https addresses are accepted", () => {
  for (const bad of ["http://example.com/a.png", "https://user:pw@example.com/a.png", "https://127.0.0.1/a.png", "https://10.0.0.5/a.png", "https://[::1]/a.png", "https://localhost/a.png", "https://intranet/a.png", "https://example.com:8443/a.png", "https://metadata.internal/a.png", "ftp://example.com/a.png", "not a link"]) {
    assert.throws(() => checkMediaUrl(bad), /url must/, bad);
  }
  assert.equal(describeMediaUrl("https://cdn.example.com/path/My%20Ad.png").file, "My Ad.png");
});

test("media link: a good picture is downloaded, checked and uploaded to the ad account", async () => {
  const c = fakeClient();
  const seen = [];
  const r = await uploadMediaFromUrl({ client: c, adAccountId: "a1", url: "https://cdn.example.com/x/ad.png", fetchImpl: async (u, o) => { seen.push([u, o.redirect]); return resp(PNG, "image/png"); } });
  assert.deepEqual(r, { media_id: "m1", type: "IMAGE", bytes: PNG.length, from: "cdn.example.com" });
  assert.deepEqual(c.created[0].body, { ad_account_id: "a1", name: "ad", type: "IMAGE" });
  assert.equal(c.uploads[0].path, "/media/m1/upload");
  assert.match(c.uploads[0].name, /\.png$/);
  assert.equal(seen[0][1], "manual", "redirects are followed by hand so each one is checked");
});

test("media link: a redirect to a private or insecure address is refused, a harmless one is followed", async () => {
  const redirect = (to) => new Response(null, { status: 302, headers: { location: to } });
  await assert.rejects(uploadMediaFromUrl({ client: fakeClient(), adAccountId: "a1", url: "https://cdn.example.com/a.png", fetchImpl: async () => redirect("http://169.254.169.254/latest/meta-data") }), /url must/);
  await assert.rejects(uploadMediaFromUrl({ client: fakeClient(), adAccountId: "a1", url: "https://cdn.example.com/a.png", fetchImpl: async () => redirect("https://10.1.1.1/a.png") }), /IP address/);
  let n = 0;
  const ok = await uploadMediaFromUrl({ client: fakeClient(), adAccountId: "a1", url: "https://cdn.example.com/a.png", fetchImpl: async () => (n++ === 0 ? redirect("https://img.example.com/real.png") : resp(PNG, "image/png")) });
  assert.equal(ok.from, "img.example.com");
  await assert.rejects(uploadMediaFromUrl({ client: fakeClient(), adAccountId: "a1", url: "https://cdn.example.com/a.png", fetchImpl: async () => redirect("https://cdn.example.com/loop.png") }), /more than 3 times/);
});

test("media link: wrong type, too big, empty, or not what it claims is refused before anything is created in Snapchat", async () => {
  const c = fakeClient();
  const run = (fetchImpl) => uploadMediaFromUrl({ client: c, adAccountId: "a1", url: "https://cdn.example.com/a.bin", fetchImpl });
  await assert.rejects(run(async () => resp(PNG, "text/html")), /Snap takes JPEG or PNG/);
  await assert.rejects(run(async () => resp(PNG, "image/png", { "content-length": String(40 * 1024 * 1024) })), /limit is 32 MB/);
  await assert.rejects(run(async () => resp(new Uint8Array(0), "image/png")), /empty/);
  await assert.rejects(run(async () => resp(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]), "image/png")), /does not look like a real image\/png/);
  await assert.rejects(run(async () => new Response("nope", { status: 404 })), /answered 404/);
  assert.equal(c.created.length, 0, "nothing was created in the ad account");
  const big = new Response(new ReadableStream({ start(ctl) { for (let i = 0; i < 40; i++) ctl.enqueue(new Uint8Array(1024 * 1024).fill(1)); ctl.close(); } }), { headers: { "content-type": "video/mp4" } });
  await assert.rejects(run(async () => big), /larger than 32 MB/);
  const ok = await run(async () => resp(MP4, "video/mp4"));
  assert.equal(ok.type, "VIDEO");
});
