import test from "node:test";
import assert from "node:assert/strict";
import { sectionFor, releaseNotes } from "../scripts/release-notes.js";

const LOG = "# Changelog\n\n## Unreleased\n\n- Next thing.\n\n## 0.2.0 (2026-01-02)\n\n- Added B.\n- Fixed C.\n\n## 0.1.0 (2026-01-01)\n\n- First.\n";

test("release notes are the version's CHANGELOG section", () => {
  assert.equal(sectionFor(LOG, "0.2.0"), "- Added B.\n- Fixed C.");
  assert.equal(sectionFor(LOG, "0.1.0"), "- First.");
  assert.equal(sectionFor(LOG, "0.3.0"), null);
  assert.match(releaseNotes(LOG, "v0.2.0"), /^- Added B\.\n- Fixed C\.\n\n---/);
  assert.match(releaseNotes(LOG, "0.3.0"), /^See CHANGELOG\.md/);
});

test("the real CHANGELOG has notes for the current version", async () => {
  const { readFileSync } = await import("node:fs");
  const v = JSON.parse(readFileSync("package.json", "utf8")).version;
  assert.ok(sectionFor(readFileSync("CHANGELOG.md", "utf8"), v), `CHANGELOG.md has no section for ${v}`);
});
