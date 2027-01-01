// The files of a data folder that hold a word, for the tests that prove something left every byte of it.
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? files(join(dir, entry.name)) : entry.isFile() ? [join(dir, entry.name)] : []));

/** Relative names, leaving out what the fake engine was told, which is the test's own. A server at work renames and removes
 * files between the listing and the reading. What it renamed may be under a name the listing did not see, so the whole look
 * is made again instead of leaving the file out; one that keeps vanishing fails. */
export function holding(data: string, word: string): string[] {
  for (let left = 20; ; left -= 1) {
    try {
      return files(data).filter((file) => !file.endsWith("fake-claude-dump.json") && readFileSync(file).includes(word)).map((file) => file.slice(data.length + 1));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT" || left === 0) throw error;
    }
  }
}
