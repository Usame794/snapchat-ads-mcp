// Where the change log and the audit log live. On your computer they are files (this file). A hosted version plugs in a database
// with the same three calls, so the safety rules (24-hour limits, undo, audit) run unchanged on top of either one.
//   append(name, line)  adds one line at the end. Throws if it cannot be written.
//   read(name)          the whole text, or null when nothing was ever written. Throws on any other problem.
//   stamp(name)         { size, mtimeMs } of what is stored, or null when nothing is stored. Used to skip re-reading an unchanged log.
import { appendFileSync, readFileSync, statSync } from "node:fs";

export const fileStorage = {
  append(name, line) {
    appendFileSync(name, line, { mode: 0o600 });
  },
  read(name) {
    try {
      return readFileSync(name, "utf8");
    } catch (e) {
      if (e.code === "ENOENT") return null;
      throw e;
    }
  },
  stamp(name) {
    try {
      const st = statSync(name);
      return { size: st.size, mtimeMs: st.mtimeMs };
    } catch (e) {
      if (e.code === "ENOENT") return null;
      throw e;
    }
  },
};

let current = fileStorage;
export const storage = () => current;
export function useStorage(next) {
  for (const k of ["append", "read", "stamp"]) if (typeof next?.[k] !== "function") throw new Error(`Storage needs a ${k}() function`);
  current = next;
}
