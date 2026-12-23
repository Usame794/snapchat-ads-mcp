// Prints the GitHub release notes for a version: its CHANGELOG.md section, then the install hint.
// Usage: node scripts/release-notes.js 0.11.35   (or pass v0.11.35)
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

export function sectionFor(changelog, version) {
  const lines = changelog.split("\n");
  const start = lines.findIndex((l) => new RegExp(`^## ${version.replace(/\./g, "\\.")}( |$)`).test(l));
  if (start === -1) return null;
  let end = lines.findIndex((l, i) => i > start && /^## /.test(l));
  if (end === -1) end = lines.length;
  return lines.slice(start + 1, end).join("\n").trim() || null;
}

export function releaseNotes(changelog, version) {
  const v = version.replace(/^v/, "");
  const body = sectionFor(changelog, v);
  const hint = "Claude Desktop: download the .mcpb file and open it.";
  return body ? `${body}\n\n---\nFull history: CHANGELOG.md. ${hint}\n` : `See CHANGELOG.md for what changed. ${hint}\n`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const version = process.argv[2];
  if (!/^v?\d+\.\d+\.\d+$/.test(version ?? "")) { console.error("Usage: node scripts/release-notes.js 0.11.35"); process.exit(1); }
  const root = join(dirname(fileURLToPath(import.meta.url)), "..");
  process.stdout.write(releaseNotes(readFileSync(join(root, "CHANGELOG.md"), "utf8"), version));
}
