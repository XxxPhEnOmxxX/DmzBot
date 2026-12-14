// Which engine sign-ins in the server's HOME a bot box keeps. A box that has the server's HOME (a My Cloud; on a Team Cloud
// a turn's box has its audience's engine home instead) keeps only the sign-in of the engine account its process runs:
// every other engine's and every other account's sign-in file there is masked, and so are the folders only the server
// reads. Security: a spawn that names no engine keeps none.
import { realpathSync, statSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";

import { ENGINE_FOLDERS } from "../engine-homes/layout.ts";
import { under, type SignInMasks } from "./plan.ts";

/** Folders in the server's HOME only the server reads: the edge's TLS certificate and ACME account. */
export const SERVER_ONLY_HOME_FOLDERS = [".dmz-edge"] as const;

/** An engine's sign-in files that ENGINE_FOLDERS does not name: `files` under `home`, a folder in the server's HOME. */
export interface ServerModeSignIn { drivers: readonly string[]; home: string; files: readonly string[] }

/** The sign-ins of the engines ENGINE_FOLDERS leaves out (the 2026-12-13-05 inventory, finding 3), where each engine's
 * CLI keeps them in HOME on Linux, as its driver reads them (server/drivers/acp/), with the files that keep a key beside
 * them. In server mode every box masks them all, its own engine's too: none of these engines signs in through the broker. */
export const SERVER_MODE_SIGN_INS: readonly ServerModeSignIn[] = [
  { drivers: ["qwenAgent"], home: ".qwen", files: ["oauth_creds.json", "settings.json", ".env"] },
  { drivers: ["hermesAgent"], home: ".hermes", files: ["auth.json", ".env", "config.yaml"] },
  { drivers: ["clineAgent"], home: ".cline", files: ["data/settings/providers.json", "data/secrets.json"] },
  { drivers: ["copilotAgent"], home: ".copilot", files: ["config.json"] },
  { drivers: ["copilotAgent"], home: ".config/gh", files: ["hosts.yml"] },
  { drivers: ["commandCodeAgent"], home: ".commandcode", files: ["auth.json", "auth.staging.json", "auth.local.json"] },
  { drivers: ["minimaxCodeAgent"], home: ".minimax", files: ["auth.json", "auth-state.json", "credentials.enc"] },
  { drivers: ["qoderAgent"], home: ".qoder", files: [".auth/user"] },
  { drivers: ["kiroAgent"], home: ".local/share/kiro-cli", files: ["data.sqlite3", "data.sqlite3-wal"] },
  { drivers: ["devinAgent"], home: ".local/share/devin", files: ["credentials.toml"] },
  { drivers: ["devinAgent"], home: ".config/devin", files: ["credentials.toml"] },
  { drivers: ["ompAgent"], home: ".omp/agent", files: ["auth.json", "models.yml"] },
  { drivers: ["mistralVibeAgent"], home: ".vibe", files: [".env", "whoami_cache.json"] },
];

/** Every sign-in file of `driver`'s engine at its default place in `home`: its ENGINE_FOLDERS files and its own above. */
export function engineSignInFiles(driver: string, home: string): string[] {
  return [
    ...ENGINE_FOLDERS.filter((folder) => folder.drivers.includes(driver)).flatMap((folder) => folder.shared.map((name) => join(home, folder.home, name))),
    ...SERVER_MODE_SIGN_INS.filter((engine) => engine.drivers.includes(driver)).flatMap((engine) => engine.files.map((name) => join(home, engine.home, name))),
  ];
}

/** Whether `driver`'s engine has a sign-in file in `home`: an instance of it by key is refused in server mode, as its box
 * would show the file beside the key (Task 16 passes this as serverModeRefusalOf's loginFilePresent). */
export function signInFilePresent(driver: string, home: string, fs: Pick<SignInFiles, "isFile"> = files): boolean {
  return engineSignInFiles(driver, home).some((path) => fs.isFile(path));
}

export interface SignInFiles {
  realpath(path: string): string | null;
  isFile(path: string): boolean;
  isDirectory(path: string): boolean;
}

const files: SignInFiles = {
  realpath: (path) => { try { return realpathSync(path); } catch { return null; } },
  isFile: (path) => { try { return statSync(path).isFile(); } catch { return false; } },
  isDirectory: (path) => { try { return statSync(path).isDirectory(); } catch { return false; } },
};

/** `serverMode` also masks every SERVER_MODE_SIGN_INS file, in every box. Only paths that exist now: bubblewrap makes a missing mount target, which in a read-write HOME would leave an empty
 * sign-in file on the server's own disk. Real paths, so a link into HOME is masked where it points; returned under HOME
 * as the box has it. */
export function signInMasks(input: { home: string; dataDir: string; env: Record<string, string | undefined>; engine?: string | null; serverMode?: boolean }, fs: SignInFiles = files): SignInMasks {
  const home = fs.realpath(input.home) ?? resolve(input.home), dataDir = fs.realpath(input.dataDir) ?? resolve(input.dataDir);
  const spawnHome = input.env.HOME && isAbsolute(input.env.HOME) ? input.env.HOME : input.home;
  const lexical = (path: string) => under(resolve(path), resolve(input.home)) ? join(home, relative(resolve(input.home), resolve(path))) : resolve(path);
  const inHome = (path: string) => under(path, home) && !under(path, dataDir);
  const defaults = ENGINE_FOLDERS.flatMap((folder) => folder.shared.map((name) => join(home, folder.home, name)));
  const outside = input.serverMode ? SERVER_MODE_SIGN_INS.flatMap((engine) => engine.files.map((name) => join(home, engine.home, name))) : [];
  const ownFiles = new Set<string>(), aliases = new Set<string>();
  for (const folder of ENGINE_FOLDERS) {
    if (!input.engine || !folder.drivers.includes(input.engine)) continue;
    const named = folder.env ? input.env[folder.env] : undefined;
    const base = named && isAbsolute(named) ? named : join(spawnHome, folder.home);
    for (const name of folder.shared) {
      const path = join(base, name), real = fs.realpath(path), fallback = join(home, folder.home, name);
      // Security: the folders are a bot's to write, so a link is followed only to this same file in HOME (DmzBot's own
      // engine folder linking the person's login) or through a linked folder, never to another engine's sign-in.
      const throughFolder = real !== null && real === join(fs.realpath(dirname(path)) ?? dirname(path), basename(path)) && inHome(real) && !defaults.includes(real) && !outside.includes(real);
      if (real && (real === lexical(path) || real === fallback || throughFolder)) { ownFiles.add(real); aliases.add(lexical(path)); }
      // The driver's own sign-in check also takes the HOME default where the folder is a shared XDG one.
      if (folder.env?.startsWith("XDG_") && fs.realpath(fallback) === fallback) ownFiles.add(fallback);
    }
  }
  const own = [...ownFiles].filter((path) => inHome(path) && fs.isFile(path));
  const masked: string[] = [];
  for (const alias of [...defaults, ...outside]) {
    const real = fs.realpath(alias);
    if (!real || !inHome(real) || !fs.isFile(real)) continue;
    aliases.add(alias);
    if (!ownFiles.has(real) && !masked.includes(real)) masked.push(real);
  }
  const hidden = SERVER_ONLY_HOME_FOLDERS.map((name) => fs.realpath(join(home, name))).filter((path): path is string => path !== null && inHome(path) && fs.isDirectory(path));
  // Security: every folder between HOME and a sign-in, and between HOME and each name it is reached by, is a mount point
  // too, so a bot cannot rename one away and leave the file at a path the next box does not mask.
  const folders = new Set<string>();
  for (const file of [...own, ...masked, ...[...aliases].filter(inHome)]) {
    for (let folder = dirname(file); folder !== home && under(folder, home); folder = dirname(folder)) if (fs.isDirectory(folder)) folders.add(folder);
  }
  const inBox = (path: string) => join(resolve(input.home), relative(home, path));
  return {
    folders: [...folders].sort((a, b) => a.split(sep).length - b.split(sep).length || a.localeCompare(b)).map(inBox),
    own: own.map(inBox), masked: masked.map(inBox), hidden: hidden.map(inBox),
  };
}
