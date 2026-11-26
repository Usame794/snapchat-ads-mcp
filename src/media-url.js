// Upload a picture or video from a web link, for the hosted version (which has no folder on your computer to read a file from).
// Careful by design: https only, no passwords in the address, no private or internal addresses, a few redirects each checked the same
// way, a size limit (Snap's simple upload takes up to 32 MB), only the four file types Snap accepts, and the bytes must really look
// like what the server says they are. Nothing is sent to Snapchat until the person approves the preview.
import { logChange } from "./changes.js";
import { SIMPLE_UPLOAD_MAX } from "./create.js";

const TYPES = {
  "image/jpeg": { ext: "jpg", kind: "IMAGE", magic: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  "image/png": { ext: "png", kind: "IMAGE", magic: (b) => b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 },
  "video/mp4": { ext: "mp4", kind: "VIDEO", magic: (b) => String.fromCharCode(b[4], b[5], b[6], b[7]) === "ftyp" },
  "video/quicktime": { ext: "mov", kind: "VIDEO", magic: (b) => String.fromCharCode(b[4], b[5], b[6], b[7]) === "ftyp" },
};
const MAX_REDIRECTS = 3;
const TIMEOUT_MS = 30_000;

// Throws a plain sentence when the address is not one we will fetch.
export function checkMediaUrl(raw) {
  let u;
  try {
    u = new URL(String(raw));
  } catch {
    throw new Error("url must be a full web address such as https://example.com/video.mp4");
  }
  if (u.protocol !== "https:") throw new Error("url must start with https://");
  if (u.username || u.password) throw new Error("url must not contain a username or password");
  if (u.port && u.port !== "443") throw new Error("url must use the normal https port");
  const h = u.hostname.toLowerCase();
  if (h === "localhost" || h.endsWith(".localhost") || h.endsWith(".local") || h.endsWith(".internal") || h.endsWith(".lan")) throw new Error("url must be a public web address");
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(h) || h.includes(":") || h.startsWith("[")) throw new Error("url must use a domain name, not an IP address");
  if (!h.includes(".")) throw new Error("url must be a public web address");
  return u;
}

export function describeMediaUrl(raw) {
  const u = checkMediaUrl(raw);
  const last = decodeURIComponent(u.pathname.split("/").filter(Boolean).pop() ?? "");
  return { host: u.hostname, file: last || "(no file name in the address)" };
}

async function download(url, fetchImpl) {
  let current = checkMediaUrl(url);
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const res = await fetchImpl(current.href, { redirect: "manual", signal: AbortSignal.timeout(TIMEOUT_MS), headers: { Accept: "image/jpeg,image/png,video/mp4,video/quicktime" } });
    if ([301, 302, 303, 307, 308].includes(res.status)) {
      const next = res.headers.get("location");
      if (!next) throw new Error("The link redirects but does not say where.");
      current = checkMediaUrl(new URL(next, current).href);
      continue;
    }
    if (!res.ok) throw new Error(`The link answered ${res.status}. Check that it is public and still exists.`);
    const type = String(res.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
    const spec = TYPES[type];
    if (!spec) throw new Error(`The link is "${type || "unknown type"}". Snap takes JPEG or PNG pictures and MP4 or MOV videos.`);
    const declared = Number(res.headers.get("content-length"));
    if (declared > SIMPLE_UPLOAD_MAX) throw new Error(`The file is ${(declared / 1048576).toFixed(1)} MB; from a link the limit is 32 MB. Compress it, or upload it from your computer.`);
    const reader = res.body.getReader();
    const chunks = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > SIMPLE_UPLOAD_MAX) {
        await reader.cancel();
        throw new Error("The file is larger than 32 MB; from a link the limit is 32 MB. Compress it, or upload it from your computer.");
      }
      chunks.push(value);
    }
    if (!size) throw new Error("The link returned an empty file.");
    const bytes = new Uint8Array(size);
    let at = 0;
    for (const c of chunks) { bytes.set(c, at); at += c.length; }
    if (!spec.magic(bytes)) throw new Error(`The file does not look like a real ${type} (its first bytes do not match). Not uploaded.`);
    return { bytes, type, spec, size, finalHost: current.hostname };
  }
  throw new Error(`The link redirects more than ${MAX_REDIRECTS} times.`);
}

export async function uploadMediaFromUrl({ client, adAccountId, url, name, logFile, fetchImpl = fetch }) {
  const got = await download(url, fetchImpl);
  const { file } = describeMediaUrl(url);
  const label = String(name ?? file.replace(/\.[A-Za-z0-9]+$/, "") ?? "").trim() || `upload-${Date.now()}`;
  const fileName = `${label.replace(/[^\w.-]+/g, "_").slice(0, 60)}.${got.spec.ext}`;
  const media = await client.createEntity("media", { ad_account_id: adAccountId, name: label, type: got.spec.kind });
  try {
    const form = new FormData();
    form.append("file", new Blob([got.bytes], { type: got.type }), fileName);
    await client.upload(`/media/${media.id}/upload`, form);
  } catch (e) {
    logChange({ entity: "media_upload", id: media.id, change: `upload from link FAILED: ${e.message}` }, logFile);
    throw new Error(`${e.message}. The media entity ${media.id} was created but the upload did not complete; try again or ignore it.`);
  }
  logChange({ entity: "media_upload", id: media.id, change: `uploaded ${fileName} (${got.spec.kind}, ${got.size} bytes) from ${got.finalHost}` }, logFile);
  return { media_id: media.id, type: got.spec.kind, bytes: got.size, from: got.finalHost };
}
