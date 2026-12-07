// Who may sign in, and whether changes are allowed at all. Pure rules (no Cloudflare in here) so Node tests can check them.
//   ALLOWED_MEMBERS  a list of Snapchat member ids, or "*" to let everyone in
//   BLOCKED_MEMBERS  a list of member ids that are always refused, even when everyone is allowed (the way to remove one person)
//   HOSTED_READ_ONLY "1" turns changes off for everyone at once, whatever people ticked (the emergency switch)
const list = (v) => String(v ?? "").split(/[,;\s]+/).map((s) => s.trim()).filter(Boolean);

export function memberAccess(env, memberId) {
  if (list(env.BLOCKED_MEMBERS).includes(memberId)) return { allowed: false, reason: "blocked" };
  const allow = list(env.ALLOWED_MEMBERS);
  if (allow.includes("*") || allow.includes(memberId)) return { allowed: true };
  return { allowed: false, reason: "not_approved" };
}

export const everyoneAllowed = (env) => list(env.ALLOWED_MEMBERS).includes("*");
export const writesDisabled = (env) => String(env.HOSTED_READ_ONLY ?? "") === "1";
// The click on the service's own page before a change is applied (a link the AI hands to the person). OFF by default: people found the
// links tiring, and the preview plus the AI app's own permission prompt is the approval. An operator who wants the page back sets
// HOSTED_PAGE_APPROVAL=1; only then does the sign-in page offer the choice and do old "page" choices count.
export const outsideApprovalOn = (env) => String(env.HOSTED_PAGE_APPROVAL ?? "") === "1";
