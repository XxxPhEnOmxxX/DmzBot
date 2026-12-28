import { readdirSync, readFileSync, type Dirent } from "node:fs";
import { join } from "node:path";

const unlessGone = <T>(read: () => T): T | null => {
  try { return read(); } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
};

/** Every file under `root` with its bytes, by its path from there, while a server still works in it: only what the server
 * deleted between the listing and the reading is passed over. A root that is not there, or a file that cannot be read,
 * still throws, so a test that looks for a leaked secret never takes "not read" for "not there". */
export function* liveFiles(root: string): Generator<[name: string, bytes: Buffer]> {
  function* walk(entries: Dirent[], under: string): Generator<[string, Buffer]> {
    for (const entry of entries) {
      const name = join(under, entry.name), path = join(root, name);
      if (entry.isDirectory()) yield* walk(unlessGone(() => readdirSync(path, { withFileTypes: true })) ?? [], name);
      else if (entry.isFile()) {
        const bytes = unlessGone(() => readFileSync(path));
        if (bytes) yield [name, bytes];
      }
    }
  }
  yield* walk(readdirSync(root, { withFileTypes: true }), "");
}
