// The files of their own a person points at for who asks through a link (2026-12-13-14 L6d). The link keeps each file's
// real path, which stays on the server; only a copy, taken for one turn, reaches the agent that answers.
// Security invariant: the roots are the caller's and are judged again at each copy, and a copy never follows a shortcut:
// what is opened must be the very path that was pointed.
import { realpathSync, statSync, writeFileSync } from "node:fs";
import { basename, isAbsolute, join, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";

import { MESSAGE_FILE_MAX_BYTES, openMessageFile } from "../message-file.ts";
import { inSecretFolder } from "../secret-folder.ts";

export interface PointedFile {
  name: string;
  path: string;
}

const real = (path: string): string | null => {
  try {
    return realpathSync(path);
  } catch {
    return null;
  }
};

/** `roots` are folders, or single files. Null for anything but a plain file within them and within the attachment limit. */
export function pointFile(path: string, roots: readonly string[]): PointedFile | null {
  const allowed = roots.flatMap((root) => real(root) ?? []);
  for (const candidate of isAbsolute(path) ? [path] : allowed.map((root) => resolve(root, path))) {
    const found = real(candidate);
    if (found === null || !allowed.some((root) => found === root || found.startsWith(root + sep))) continue;
    const stat = statSync(found, { throwIfNoEntry: false });
    return stat?.isFile() && stat.size <= MESSAGE_FILE_MAX_BYTES && !inSecretFolder(found) ? { name: basename(found), path: found } : null;
  }
  return null;
}

/** A name alone: no folder, no leading dot, and none twice. */
function freeName(wanted: string, taken: Set<string>): string {
  const base = basename(wanted.replaceAll("\\", "/")).replace(/^\.+/, "") || "file";
  let name = base;
  for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${n}-${base}`;
  taken.add(name.toLowerCase());
  return name;
}

/** Copies what still passes into `into`, a new empty folder, and returns the names written. A file that was moved,
 * swapped, grew past the limit or left the roots is left out. */
export async function copyPointed(files: readonly PointedFile[], into: string, roots: readonly string[]): Promise<string[]> {
  const written: string[] = [], taken = new Set<string>();
  for (const file of files) {
    const opened = await openMessageFile(pathToFileURL(file.path).href, roots).catch(() => null);
    if (!opened) continue;
    try {
      if (opened.path !== file.path) continue;
      const name = freeName(file.name, taken);
      writeFileSync(join(into, name), await opened.handle.readFile(), { flag: "wx", mode: 0o600 });
      written.push(name);
    } finally {
      await opened.handle.close();
    }
  }
  return written;
}
