// Small helpers shared by every tool file: the answer wrapper (text), list results, errors and the id field.
// "maxResponseChars" is set once from the settings when the tools are registered.
import { z } from "zod";

// Answers longer than this are cut with a note saying how to ask for less (set by SNAP_MAX_RESPONSE_CHARS in registerTools).
export let maxResponseChars = 100_000;
export const text = (obj) => {
  let body = typeof obj === "string" ? obj : JSON.stringify(obj, null, 2);
  const cut = body.length > maxResponseChars;
  if (cut) body = `${body.slice(0, maxResponseChars)}\n...[the answer was cut at ${maxResponseChars} characters (it had ${body.length}). Ask for fewer rows (a smaller limit or an offset), a shorter date range, or response_format=concise.]`;
  return {
    content: [{ type: "text", text: body }],
    // The same answer as data, for clients that can use it. Arrays and plain text stay text only (structured content must be an object).
    ...(!cut && obj && typeof obj === "object" && !Array.isArray(obj) ? { structuredContent: JSON.parse(JSON.stringify(obj)) } : {}),
  };
};
export const conciseRow = (r) => ({ id: r.id, name: r.name, ...(r.status !== undefined ? { status: r.status } : {}), ...(r.media_status !== undefined ? { media_status: r.media_status } : {}), ...(r.type !== undefined ? { type: r.type } : {}) });
export class ListResult {
  // Without `page` the rows are returned as they are. With it, the rows are cut to limit/offset and the answer says if more exist.
  constructor(rows, notes = [], page = null) {
    this.notes = notes;
    if (!page) {
      this.items = rows;
      this.paged = null;
      return;
    }
    const { limit, offset = 0, incomplete = false, format = "detailed" } = page;
    const end = offset + limit;
    this.items = rows.slice(offset, end).map(format === "concise" ? conciseRow : (r) => r);
    this.paged = { returned: this.items.length, total_matching: rows.length, offset, has_more: rows.length > end || incomplete, next_offset: rows.length > end ? end : null };
  }
}
export const asResult = (out) => {
  if (!(out instanceof ListResult)) return text(out);
  const r = text(out.items);
  const notes = [...out.notes];
  if (out.paged?.next_offset != null && !notes.some((n) => /offset=/.test(n))) notes.push(`More rows exist: repeat the call with offset=${out.paged.next_offset}.`);
  const wasCut = /\.\.\.\[the answer was cut at/.test(r.content[0].text);
  // A cut answer carries no rows as data (the text above is only part of them); it still satisfies the declared output schema.
  r.structuredContent = wasCut
    ? { items: [], returned: 0, has_more: true, notes: ["The answer was too long and was cut. Ask for fewer rows (a smaller limit or an offset), a shorter date range, or response_format=concise."] }
    : { items: out.items, ...(out.paged ?? {}), ...(notes.length ? { notes } : {}) };
  if (notes.length) r.content.push({ type: "text", text: `NOTE: ${notes.join(" ")}` });
  return r;
};
export const fail = (e) => ({ isError: true, content: [{ type: "text", text: `Error: ${e.message}` }] });

export const brief = (o) => ({
  id: o.id,
  name: o.name,
  status: o.status,
  daily_budget: o.daily_budget_micro != null ? o.daily_budget_micro / 1e6 : undefined,
  lifetime_budget: o.lifetime_budget_micro != null ? o.lifetime_budget_micro / 1e6 : undefined,
  campaign_id: o.campaign_id,
  ad_squad_id: o.ad_squad_id,
  optimization_goal: o.optimization_goal,
  bid_strategy: o.bid_strategy,
  updated_at: o.updated_at,
});

// Ids are placed in URL paths, so only id-safe characters are accepted (no '/', '.', '?', '#', '%').
export const id = () => z.string().regex(/^[A-Za-z0-9_-]{1,64}$/, "must be an id (letters, digits, '-' or '_')");
export const TWO_STEP = " Two steps: confirm=false returns a preview and an approval_token; to apply, repeat the same arguments with confirm=true and that approval_token.";
export const setMaxResponseChars = (n) => { maxResponseChars = n; };
