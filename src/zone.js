// The time zone of the ad account being worked on, for the length of one tool call. Snap wants every daily report to start at local
// midnight, so a window that crosses a clock change (a US account in early November, a European one in late October) needs the
// offset of each day's own midnight, not today's. AsyncLocalStorage keeps the zone separate for calls that overlap in time.
import { AsyncLocalStorage } from "node:async_hooks";
import { offsetFor } from "./tz.js";

const store = new AsyncLocalStorage();
// A tool call runs inside runWithZone; the first time it learns the account's zone it records it in that call's own holder, which every
// later step of the same call (even after awaits) reads. Calls that overlap in time each have their own holder.
// `signal` is the MCP client's cancellation signal for this call (the person pressed stop): requests to Snap stop when it fires.
// `readCache` is true only inside a read-only tool: then SnapClient may answer a repeated GET from its short cache. Tools that change
// something, and every check they make before sending, always read fresh from Snap.
export const runWithZone = (fn, signal = null, { readCache = false } = {}) => store.run({ zone: null, signal, readCache }, fn);
export const readCacheAllowed = () => store.getStore()?.readCache === true;
export const currentSignal = () => store.getStore()?.signal ?? null;
export const useZone = (zone) => {
  const holder = store.getStore();
  if (holder) holder.zone = zone || null;
};
export const currentZone = () => store.getStore()?.zone ?? null;

// "+HH:MM" in force at local midnight at the start of the calendar day y-m-d, or null when it cannot be worked out.
export function offsetAtMidnight(zone, y, m, d) {
  if (!zone) return null;
  const guess = offsetFor(zone, new Date(Date.UTC(y, m - 1, d - 1, 12)));
  if (!guess) return null;
  const mins = (guess[0] === "-" ? -1 : 1) * (Number(guess.slice(1, 3)) * 60 + Number(guess.slice(4, 6)));
  const instant = new Date(Date.UTC(y, m - 1, d, 0, 0, 0) - mins * 60_000);
  return offsetFor(zone, instant) ?? guess;
}
