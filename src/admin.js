// Account and billing admin, read-only: the ad account's settings, its billing centers and who has access with which role. It never
// changes anything. Names, emails and addresses are masked or left out: the answer lands in a chat history. Each part is read on
// its own, because a login may be allowed to see some of them and not others; a part that cannot be read says why.
import { maskLogin } from "./identity.js";

const one = (row, key) => (row && typeof row === "object" && row[key] && typeof row[key] === "object" ? row[key] : row);
const reason = (e) => String(e?.message ?? e).replace(/\s+/g, " ").slice(0, 160);
const money = (micro) => (micro == null ? null : Number(micro) / 1e6);

async function section(fn) {
  try {
    return { ok: true, value: await fn() };
  } catch (e) {
    return { ok: false, why: reason(e) };
  }
}

export async function accountAdmin(client, { adAccountId, maxPeople = 40 }) {
  const acct = (await client.request("GET", `/adaccounts/${adAccountId}`)).adaccounts?.[0]?.adaccount ?? {};
  const org = acct.organization_id ?? null;
  const out = {
    ad_account: {
      name: acct.name ?? null,
      status: acct.status ?? null,
      currency: acct.currency ?? null,
      timezone: acct.timezone ?? null,
      billing_type: acct.billing_type ?? null,
      type: acct.type ?? null,
      lifetime_spend_cap: money(acct.lifetime_spend_cap_micro),
      funding_sources: (acct.funding_source_ids ?? []).length,
      created_at: acct.created_at ?? null,
    },
  };
  const unavailable = {};

  if (org) {
    const bc = await section(async () => (await client.listPaged(`/organizations/${org}/billingcenters`, "billingcenter")).items.map((b) => one(b, "billingcenter")));
    if (bc.ok) out.billing_centers = bc.value.map((b) => ({ id: b.id, name: b.name ?? null, currency: b.currency ?? null, country: b.country ?? null }));
    else unavailable.billing_centers = bc.why;

    const members = await section(async () => (await client.listPaged(`/organizations/${org}/members`, "member")).items.map((m) => one(m, "member")));
    const roles = await section(async () => (await client.listPaged(`/adaccounts/${adAccountId}/roles`, "role")).items.map((r) => one(r, "role")));
    if (members.ok || roles.ok) {
      const byId = new Map((members.ok ? members.value : []).map((m) => [m.id, m]));
      const rows = [];
      if (roles.ok) {
        for (const r of roles.value) {
          const m = byId.get(r.member_id) ?? {};
          rows.push({ person: maskLogin(m) ?? "(a member, details not visible to this login)", role: r.type ?? r.role ?? null, status: m.member_status ?? null });
        }
      } else {
        for (const m of byId.values()) rows.push({ person: maskLogin(m), role: null, status: m.member_status ?? null });
      }
      const count = {};
      for (const r of rows) count[r.role ?? "unknown"] = (count[r.role ?? "unknown"] ?? 0) + 1;
      out.access = { people: rows.length, by_role: count, list: rows.slice(0, maxPeople), ...(rows.length > maxPeople ? { note: `${rows.length} people; the first ${maxPeople} are shown.` } : {}), ...(roles.ok ? {} : { note: "Roles could not be read, so only the organization's members are listed." }) };
    }
    if (!members.ok && !roles.ok) unavailable.access = `${members.why}${roles.why !== members.why ? ` / ${roles.why}` : ""}`;
  } else {
    unavailable.organization = "This ad account did not say which organization it belongs to, so billing centers and access could not be looked up.";
  }
  if (Object.keys(unavailable).length) out.could_not_read = unavailable;
  out.note = "Read-only. Emails and addresses are masked or left out. Funding sources, card expiry and credit: use snap_billing_check. Invoices and payments are managed in Ads Manager.";
  return out;
}
