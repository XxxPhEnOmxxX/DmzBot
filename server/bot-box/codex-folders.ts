// The Codex folder of a box's HOME (the server's, or on a Team Cloud an audience's). The server reads and writes it
// outside the box, so a turn must not put something else at its name, a link above all.
// Security: each one, and every folder between HOME and it, is bound over itself. A mount point cannot be renamed,
// removed or replaced; what is in it stays the turn's to write. A name that is already a link cannot be a mount point, so
// only the folder behind it is held, and only where that folder is in this HOME.
import { mkdirSync, realpathSync, statSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";

import { MOVED_FOLDERS, under, type SignInMasks } from "./plan.ts";

/** The variables that name a folder Codex keeps its state in. */
const CODEX_FOLDER_ENV = ["CODEX_HOME", "CODEX_SQLITE_HOME"] as const;

/** `signIns` with the Codex folders of `home` among the folders bound over themselves, parents first. Makes `.codex` where
 * it is missing, as a name with nothing at it is a bot's to take; a folder the environment names is held where it exists.
 * `audience`: `home` is an audience's engine home, which is in the data folder. */
export function holdCodexFolders(input: { home: string; dataDir: string; audience: boolean; envs: ReadonlyArray<Record<string, string | undefined>> }, signIns?: SignInMasks): SignInMasks {
  const home = resolve(input.home);
  for (const name of [".codex", ...(input.audience ? [MOVED_FOLDERS] : [])]) {
    try { mkdirSync(join(home, name), { mode: 0o700 }); } catch (error) {
      // Something is there already, or there is no HOME to bind. Anything else leaves the name open: refuse the spawn.
      if (!["EEXIST", "ENOENT"].includes((error as NodeJS.ErrnoException).code ?? "")) throw error;
    }
  }
  const real = (path: string) => { try { return realpathSync(path); } catch { return null; } };
  const realHome = real(home), dataDir = real(input.dataDir) ?? resolve(input.dataDir);
  const named = input.envs.flatMap((env) => CODEX_FOLDER_ENV.map((name) => env[name])).filter((path): path is string => Boolean(path) && isAbsolute(path!));
  const folders = new Set(signIns?.folders ?? []);
  for (const path of [join(home, ".codex"), ...named]) {
    const found = real(path);
    if (!realHome || !found || found === realHome || !under(found, realHome) || (!input.audience && under(found, dataDir))) continue;
    if (!statSync(found).isDirectory()) continue;
    for (let folder = found; folder !== realHome; folder = dirname(folder)) folders.add(join(home, relative(realHome, folder)));
  }
  return {
    own: [], masked: [], hidden: [], ...signIns,
    folders: [...folders].sort((a, b) => a.split(sep).length - b.split(sep).length || a.localeCompare(b)),
  };
}
