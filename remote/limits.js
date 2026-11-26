// The counting rules for rate limits (no Cloudflare in here, so Node tests can run them).
// A sliding window: allowed while fewer than `limit` hits happened in the last `windowMs`. Mutates `hits`.
export function check(hits, limit, windowMs, now = Date.now()) {
  while (hits.length && hits[0] <= now - windowMs) hits.shift();
  if (hits.length >= limit) return { allowed: false, retryAfter: Math.max(1, Math.ceil((hits[0] + windowMs - now) / 1000)) };
  hits.push(now);
  return { allowed: true, retryAfter: 0 };
}

// What counts, per address. Defaults are for real use; the local test sets them differently through settings.
export function limitFor(pathname, env) {
  const n = (v, d) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : d);
  if (pathname === "/register") return { bucket: "register", limit: n(env.RL_REGISTER_PER_HOUR, env.PAID_PLAN === "1" ? 60 : 10), windowMs: 3_600_000 };
  if (pathname === "/authorize" || pathname === "/token" || pathname === "/callback") return { bucket: "signin", limit: n(env.RL_SIGNIN_PER_MIN, env.PAID_PLAN === "1" ? 240 : 60), windowMs: 60_000 };
  if (pathname.startsWith("/approve/")) return { bucket: "approve", limit: n(env.RL_SIGNIN_PER_MIN, env.PAID_PLAN === "1" ? 240 : 60), windowMs: 60_000 };
  return null;
}
