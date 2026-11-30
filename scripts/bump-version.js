// Prepares a release: node scripts/bump-version.js 0.11.8
// Sets the version in every file that carries it and names the "## Unreleased" changelog section after the new version.
// It changes files only. Commit them on a branch and open a pull request; the release itself runs when the tag exists (the auto-release workflow creates it when this lands on main).
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const next = process.argv[2];
if (!/^\d+\.\d+\.\d+$/.test(next ?? "")) {
  console.error("Usage: node scripts/bump-version.js 0.11.8");
  process.exit(1);
}
const read = (f) => readFileSync(join(root, f), "utf8");
const write = (f, s) => writeFileSync(join(root, f), s);
const current = JSON.parse(read("package.json")).version;
if (current === next) { console.error(`package.json is already at ${next}.`); process.exit(1); }

const log = read("CHANGELOG.md");
if (!/^## Unreleased$/m.test(log)) { console.error('CHANGELOG.md has no "## Unreleased" section. Add your entries under one, then run this again.'); process.exit(1); }

const files = ["package.json", "manifest.json", "server.json", "src/index.js", "remote/user-session.js"];
for (const f of files) {
  const before = read(f);
  const after = before.split(current).join(next);
  if (after === before) { console.error(`${f} does not contain ${current}; nothing changed in it.`); process.exit(1); }
  write(f, after);
  console.log(`${f}: ${current} -> ${next}`);
}
// package-lock.json carries the package's own version in two places. Set exactly those two (a text replace could hit another package that has the same version number).
const lock = JSON.parse(read("package-lock.json"));
lock.version = next;
if (lock.packages?.[""]) lock.packages[""].version = next;
write("package-lock.json", `${JSON.stringify(lock, null, 2)}\n`);
console.log(`package-lock.json: -> ${next}`);
write("CHANGELOG.md", log.replace(/^## Unreleased$/m, `## ${next} (${new Date().toISOString().slice(0, 10)})`));
console.log(`CHANGELOG.md: "Unreleased" is now ${next}`);
console.log(`\nNext: npm test, commit, open a pull request and merge it. The auto-release workflow then creates the tag v${next} and publishes (when AUTO_PUBLISH is on). Without it, push the tag yourself: git tag v${next} && git push origin v${next}`);
