import test from "node:test";
import assert from "node:assert/strict";
import { offsetFor } from "../src/tz.js";

test("offsetFor: gives the UTC offset of an ad account's time zone, and null when it cannot", () => {
  const now = new Date("2026-11-25T12:00:00Z");
  assert.equal(offsetFor("Asia/Riyadh", now), "+03:00");
  assert.equal(offsetFor("Asia/Kolkata", now), "+05:30");
  assert.equal(offsetFor("UTC", now), "+00:00");
  assert.equal(offsetFor("America/Los_Angeles", now), "-08:00");
  assert.equal(offsetFor("Not/AZone", now), null);
  assert.equal(offsetFor(undefined, now), null);
});
