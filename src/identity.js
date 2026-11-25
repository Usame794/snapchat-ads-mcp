// What the tools may say about the signed-in person. Snapchat's /me returns the email, username and several internal ids; none of
// that is needed to use the tools, and it would land in the person's chat history. The tools get a masked label (enough to tell
// two logins apart) and the member status, nothing else.
export function maskLogin(me) {
  const raw = String((me && (me.email || me.display_name || me.snapchat_username)) || "").trim();
  if (!raw) return null;
  const at = raw.indexOf("@");
  if (at > 0) return `${raw[0]}***@${raw.slice(at + 1)}`;
  return `${raw.slice(0, 1)}***`;
}

export function publicMe(me) {
  const m = (me && typeof me === "object") ? me : {};
  return { signed_in: true, signed_in_as: maskLogin(m), member_status: m.member_status ?? null };
}
