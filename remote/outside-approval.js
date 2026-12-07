// A change made through the hosted connector is only applied after the person clicks Approve on a page of this service. The AI app never
// sees that page's cookie, so an instruction hidden in an ad name or a web page cannot approve anything for the person.
// The record lives in the user's own database next to the approval codes. No Cloudflare in here, so Node tests can check the rules.
import { randomBytes } from "node:crypto";

const TTL_MS = 10 * 60_000;
const MAX_SUMMARY = 6000;

// The summary is stored as JSON text, so it must never be cut in the middle (a cut text cannot be read back and the page would fail).
// A long preview is shortened as a value, with a visible note, and the rest of the summary stays whole.
export function packSummary(summary) {
  const full = JSON.stringify(summary ?? {});
  if (full.length <= MAX_SUMMARY) return full;
  const shortened = { ...summary, preview: { shortened: true, note: "Too long to show in full here. This is only the beginning; check the rest in your AI app's preview.", start: JSON.stringify(summary?.preview ?? {}).slice(0, 3000) } };
  const text = JSON.stringify(shortened);
  return text.length <= MAX_SUMMARY ? text : JSON.stringify({ tool: summary?.tool ?? null, impact: String(summary?.impact ?? "").slice(0, 300), preview: shortened.preview });
}

export class OutsideApprovals {
  constructor(sql, { now = Date.now, ttlMs = TTL_MS, publicUrl = "" } = {}) {
    this.sql = sql;
    this.now = now;
    this.ttlMs = ttlMs;
    this.publicUrl = String(publicUrl).replace(/\/+$/, "");
    sql.exec("CREATE TABLE IF NOT EXISTS outside_approvals (token TEXT PRIMARY KEY, id TEXT NOT NULL UNIQUE, tool TEXT NOT NULL, summary TEXT NOT NULL, status TEXT NOT NULL, expires INTEGER NOT NULL)");
  }

  row(where, value) {
    return this.sql.exec(`SELECT token, id, tool, summary, status, expires FROM outside_approvals WHERE ${where} = ?`, value).toArray()[0] ?? null;
  }

  prune() {
    this.sql.exec("DELETE FROM outside_approvals WHERE expires < ?", this.now() - 3_600_000);
  }

  url(id) {
    return `${this.publicUrl}/approve/${id}`;
  }

  // Called by the tool when the AI sends the apply request. Creates the waiting record the first time, then reports its state.
  status({ token, tool, summary }) {
    this.prune();
    let r = this.row("token", token);
    if (r && r.expires < this.now() && r.status === "pending") {
      this.sql.exec("DELETE FROM outside_approvals WHERE token = ?", token);
      r = null;
    }
    if (!r) {
      const id = randomBytes(24).toString("base64url");
      this.sql.exec("INSERT INTO outside_approvals (token, id, tool, summary, status, expires) VALUES (?, ?, ?, ?, 'pending', ?)", token, id, tool, packSummary(summary), this.now() + this.ttlMs);
      r = this.row("token", token);
    }
    if (r.status === "rejected") return { state: "rejected" };
    if (r.status === "approved") return { state: "approved" };
    return { state: "pending", url: this.url(r.id), expires_in_seconds: Math.max(1, Math.round((r.expires - this.now()) / 1000)) };
  }

  // The page: what is waiting, for this person's database only.
  get(id) {
    const r = this.row("id", String(id));
    if (!r) return null;
    const expired = r.status === "pending" && r.expires < this.now();
    let summary = {};
    try { summary = JSON.parse(r.summary); } catch { /* an old, cut record: show the page without details rather than fail */ }
    return { id: r.id, tool: r.tool, summary, status: expired ? "expired" : r.status };
  }

  decide(id, approve) {
    const r = this.row("id", String(id));
    if (!r) return { ok: false, reason: "not_found" };
    if (r.status !== "pending") return { ok: false, reason: r.status };
    if (r.expires < this.now()) return { ok: false, reason: "expired" };
    this.sql.exec("UPDATE outside_approvals SET status = ? WHERE id = ? AND status = 'pending'", approve ? "approved" : "rejected", r.id);
    return { ok: true, status: approve ? "approved" : "rejected" };
  }
}
