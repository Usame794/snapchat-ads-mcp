// Secrets for the hosted version. Three Worker secrets, each at least 32 characters, each with one job:
//   USER_ID_KEY  turns a Snapchat member id into our user id (so the id cannot be guessed or computed by anyone else)
//   TOKEN_KEY    protects the stored Snapchat refresh token (AES-GCM, key derived per user)
//   COOKIE_KEY   reserved for signed cookies
const enc = new TextEncoder();
const dec = new TextDecoder();

export function need(env, ...names) {
  for (const n of names) if (!env[n] || String(env[n]).length < 32) throw new Error(`${n} is missing or shorter than 32 characters`);
}

const b64 = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes)));
const unb64 = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
const b64url = (bytes) => b64(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

export async function userIdFor(env, memberId) {
  need(env, "USER_ID_KEY");
  if (!memberId || typeof memberId !== "string") throw new Error("No Snapchat member id");
  const key = await crypto.subtle.importKey("raw", enc.encode(env.USER_ID_KEY), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return b64url(await crypto.subtle.sign("HMAC", key, enc.encode(`user:${memberId}`)));
}

async function tokenKey(env, userId) {
  need(env, "TOKEN_KEY");
  const base = await crypto.subtle.importKey("raw", enc.encode(env.TOKEN_KEY), "HKDF", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "HKDF", hash: "SHA-256", salt: enc.encode("ads-mcp-token-v1"), info: enc.encode(userId) }, base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}

// The user id is bound in as additional data, so a sealed token copied into another user's database does not open.
export async function sealToken(env, userId, plain) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: enc.encode(userId) }, await tokenKey(env, userId), enc.encode(plain));
  return `${b64(iv)}.${b64(ct)}`;
}

export async function openToken(env, userId, sealed) {
  const [iv, ct] = String(sealed).split(".");
  if (!iv || !ct) throw new Error("Stored token is damaged");
  const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(iv), additionalData: enc.encode(userId) }, await tokenKey(env, userId), unb64(ct));
  return dec.decode(pt);
}

// The cookie that proves "this browser signed in as this person". Set when they sign in with Snapchat, read by the approval page.
// The AI app never receives it. Signed with a key derived from TOKEN_KEY, so no new secret has to be set.
const hmacKey = async (env) => {
  need(env, "TOKEN_KEY");
  return crypto.subtle.importKey("raw", enc.encode(`approval-cookie:${env.TOKEN_KEY}`), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
};
export async function signUserCookie(env, userId) {
  const sig = await crypto.subtle.sign("HMAC", await hmacKey(env), enc.encode(`cookie:${userId}`));
  return `${userId}.${b64url(sig)}`;
}
// Returns the user id, or null when the value is missing or was not made by us.
export async function readUserCookie(env, value) {
  const v = String(value ?? "");
  const i = v.lastIndexOf(".");
  if (i < 1) return null;
  const userId = v.slice(0, i);
  try {
    const sig = Uint8Array.from(atob(v.slice(i + 1).replace(/-/g, "+").replace(/_/g, "/") + "==".slice(0, (4 - (v.slice(i + 1).length % 4)) % 4)), (c) => c.charCodeAt(0));
    return (await crypto.subtle.verify("HMAC", await hmacKey(env), sig, enc.encode(`cookie:${userId}`))) ? userId : null;
  } catch {
    return null;
  }
}
