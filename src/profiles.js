// Public profiles (the brand identity an ad shows). A creative needs one. People do not know the profile id, so this lists them and,
// when the organization has exactly one, uses it without asking. Read-only.
const reason = (e) => String(e?.message ?? e).replace(/\s+/g, " ").slice(0, 140);
const pick = (row) => (row && typeof row === "object" && row.profile && typeof row.profile === "object" ? row.profile : row);

export async function listProfiles(client, { adAccountId }) {
  const acct = (await client.request("GET", `/adaccounts/${adAccountId}`)).adaccounts?.[0]?.adaccount ?? {};
  const paths = [];
  if (acct.organization_id) paths.push(`/organizations/${acct.organization_id}/public_profiles`, `/organizations/${acct.organization_id}/profiles`);
  paths.push(`/adaccounts/${adAccountId}/public_profiles`, `/adaccounts/${adAccountId}/profiles`);
  const failures = [];
  for (const path of paths) {
    try {
      const { items } = await client.listPaged(path, "profile");
      const rows = items.map(pick).filter((p) => p && p.id).map((p) => ({ id: p.id, name: p.display_name ?? p.name ?? p.snapchat_user_name ?? p.username ?? null, ...(p.snapchat_user_name || p.username ? { username: p.snapchat_user_name ?? p.username } : {}), ...(p.status ? { status: p.status } : {}) }));
      return { profiles: rows, source: path };
    } catch (e) {
      failures.push(`${path}: ${reason(e)}`);
    }
  }
  // No list was offered. Every creative already made in this ad account names the public profile it shows (profile_properties.profile_id),
  // so the profiles in use can be read from the creatives. Only ids are known this way, not names.
  try {
    const { items } = await client.listPaged(`/adaccounts/${adAccountId}/creatives`, "creative", { maxPages: 2 });
    const counts = new Map();
    for (const c of items) {
      const id = c?.profile_properties?.profile_id;
      if (id) counts.set(id, (counts.get(id) ?? 0) + 1);
    }
    if (counts.size) {
      const rows = [...counts].sort((a, b) => b[1] - a[1]).map(([id, n]) => ({ id, name: null, used_by_creatives: n }));
      return { profiles: rows, source: "read from this ad account's existing creatives (Snapchat offers no profile list to this login)", failures };
    }
  } catch (e) {
    failures.push(`creatives: ${reason(e)}`);
  }
  return { profiles: [], failures };
}

// The profile for a new creative: the one given, the one configured, or the only one the organization has.
export async function resolveProfile(client, { given, configured, adAccountId }) {
  if (given) return given;
  if (configured) return configured;
  let found;
  try {
    found = await listProfiles(client, { adAccountId });
  } catch (e) {
    found = { profiles: [], failures: [reason(e)] };
  }
  if (found.profiles.length === 1) return found.profiles[0].id;
  if (found.profiles.length > 1) {
    throw new Error(`This organization has ${found.profiles.length} public profiles: ${found.profiles.slice(0, 10).map((p) => `${p.name ?? "(no name)"} (${p.id})${p.used_by_creatives ? `, used by ${p.used_by_creatives} creatives` : ""}`).join("; ")}. Ask which one to use, then pass profile_id.`);
  }
  throw new Error("profile_id missing and no public profile could be found automatically. snap_list_profiles shows what this login can see; otherwise copy the id from Ads Manager (Public Profiles, the id in the page address) and pass it as profile_id.");
}
