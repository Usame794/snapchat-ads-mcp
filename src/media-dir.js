// Folder allow-list for local files this server reads and uploads (media and customer lists), ~/SnapAds unless SNAP_MEDIA_DIR says otherwise. A file must be inside it after symbolic links are resolved,
// a file must be inside that folder after symbolic links are resolved, so an instruction hidden in an ad name or a web page
// cannot make the server read some other file on the computer.
import { realpathSync } from "node:fs";
import { isAbsolute, relative, resolve, sep } from "node:path";

export function assertFileAllowed(filePath, mediaDir) {
  if (!mediaDir) return;
  let real;
  let root;
  try {
    root = realpathSync(mediaDir);
  } catch {
    throw new Error(`The upload folder (${mediaDir}) does not exist or cannot be read. Create it, or set SNAP_MEDIA_DIR to another folder.`);
  }
  try {
    real = realpathSync(resolve(String(filePath)));
  } catch {
    throw new Error(`File not found: ${filePath}`);
  }
  const rel = relative(root, real);
  if (rel === "" || rel === ".." || rel.startsWith(`..${sep}`) || isAbsolute(rel)) {
    throw new Error(`That file is outside the upload folder (${mediaDir}). Put the file inside that folder and try again (SNAP_MEDIA_DIR changes the folder; SNAP_MEDIA_DIR=any allows files from anywhere).`);
  }
}
