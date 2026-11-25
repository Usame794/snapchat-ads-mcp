// The UTC offset ("+03:00") an IANA time zone ("Asia/Riyadh") has right now. Snap wants daily reports to start at midnight in the ad
// account's own time zone, so when no offset is set by hand it is taken from the account. Returns null when it cannot be worked out.
export function offsetFor(timeZone, now = new Date()) {
  if (!timeZone || typeof timeZone !== "string") return null;
  try {
    const part = new Intl.DateTimeFormat("en-US", { timeZone, timeZoneName: "longOffset" }).formatToParts(now).find((p) => p.type === "timeZoneName")?.value ?? "";
    if (part === "GMT") return "+00:00";
    const m = /^GMT([+-])(\d{1,2}):?(\d{2})?$/.exec(part);
    if (!m) return null;
    const out = `${m[1]}${m[2].padStart(2, "0")}:${m[3] ?? "00"}`;
    return /^[+-](0\d|1[0-4]):[0-5]\d$/.test(out) ? out : null;
  } catch {
    return null;
  }
}
