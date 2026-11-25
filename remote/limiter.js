// Rate limits. Two places need them:
//   * the public sign-in endpoints (/register, /authorize, /token, /callback), per IP address, so a flood from one place cannot use up
//     the sign-in storage (each registration is a write, and the free plan allows about 1,000 a day) or grind the Snapchat login;
//   * a person's tool calls, per user, so one runaway AI loop cannot hammer Snapchat's API on their behalf.
// Counts live in memory of a small Durable Object per address. If it is evicted the count starts again, which is lenient but safe.
import { DurableObject } from "cloudflare:workers";
import { check } from "./limits.js";

export class RateLimiter extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.hits = [];
  }
  // POST ?limit=N&windowMs=M  ->  { allowed, retryAfter }
  async fetch(req) {
    const u = new URL(req.url);
    const limit = Math.max(1, Number(u.searchParams.get("limit")) || 30);
    const windowMs = Math.max(1000, Number(u.searchParams.get("windowMs")) || 60_000);
    return Response.json(check(this.hits, limit, windowMs));
  }
}

