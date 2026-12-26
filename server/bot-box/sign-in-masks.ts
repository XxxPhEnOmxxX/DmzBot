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

/** An engine's sign-in files that ENGINE_FOLDERS does not name: `files` under `home`, a folder in the server's HOME; with
 * no `files`, the folder whole. */
export interface ServerModeSignIn { drivers: readonly string[]; home: string; files?: readonly string[] }

/** The sign-ins of the engines ENGINE_FOLDERS leaves out (the 2026-12-13-05 inventory, finding 3), where each engine's
 * CLI keeps them in HOME on Linux, as its driver reads them (server/drivers/acp/), with the files that keep a key beside
 * them. In server mode every box masks them all, its own engine's too: none of these engines signs in through the broker. */
export const SERVER_MODE_SIGN_INS: readonly ServerModeSignIn[] = [
  { drivers: ["qwenAgent"], home: ".qwen", files: ["oauth_creds.json", "settings.json", ".env"] },
  { drivers: ["hermesAgent"], home: ".hermes", files: ["auth.json", ".env", "config.yaml"] },
  { drivers: ["clineAgent"], home: ".cline", files: ["data/settings/providers.json", "data/secrets.json"] },
  // Copilot CLI's documentation (github/copilot-cli, container/README.md and the changelog) keeps the login in the system
  // keychain and names no file for it in COPILOT_HOME; gh's manual (gh auth login) falls back to a plain text file it does
  // not name. Both folders whole, then: Copilot is refused in server mode, and gh is no engine.
  { drivers: ["copilotAgent"], home: ".copilot" },
  { drivers: ["copilotAgent"], home: ".config/gh" },
  { drivers: ["commandCodeAgent"], home: ".commandcode", files: ["auth.json", "auth.staging.json", "auth.local.json"] },
  { drivers: ["minimaxCodeAgent"], home: ".minimax", files: ["auth.json", "auth-state.json", "credentials.enc"] },
  { drivers: ["qoderAgent"], home: ".qoder", files: [".auth/user"] },
  { drivers: ["kiroAgent"], home: ".local/share/kiro-cli", files: ["data.sqlite3", "data.sqlite3-wal"] },
  { drivers: ["devinAgent"], home: ".local/share/devin", files: ["credentials.toml"] },
  { drivers: ["devinAgent"], home: ".config/devin", files: ["credentials.toml"] },
  // oh-my-pi's documentation (docs/providers.md, site docs/secrets): logins in the SQLite agent.db, a literal apiKey in models.yml.
  { drivers: ["ompAgent"], home: ".omp/agent", files: ["agent.db", "agent.db-wal", "models.yml"] },
  { drivers: ["mistralVibeAgent"], home: ".vibe", files: [".env", "whoami_cache.json"] },
];

/** Claude's settings, whose env block and apiKeyHelper may keep a key: masked in server mode, in HOME and in the folder
 * CLAUDE_CONFIG_DIR names, though they are no sign-in (they refuse no instance). */
export const CLAUDE_SETTINGS_FILES = ["settings.json", "settings.local.json"] as const;

/** The SERVER_MODE_SIGN_INS files at their places in `home`, and the folders it masks whole. */
export function serverModeSignIns(home: string): { files: string[]; folders: string[] } {
  return {
    files: SERVER_MODE_SIGN_INS.flatMap((engine) => (engine.files ?? []).map((name) => join(home, engine.home, name))),
    folders: SERVER_MODE_SIGN_INS.filter((engine) => !engine.files).map((engine) => join(home, engine.home)),
  };
}

/** Every sign-in of `driver`'s engine at its default place in `home`: its ENGINE_FOLDERS files and its own above (a file,
 * or a folder masked whole). */
export function engineSignInFiles(driver: string, home: string): string[] {
  return [
    ...ENGINE_FOLDERS.filter((folder) => folder.drivers.includes(driver)).flatMap((folder) => folder.shared.map((name) => join(home, folder.home, name))),
    ...SERVER_MODE_SIGN_INS.filter((engine) => engine.drivers.includes(driver)).flatMap((engine) => (engine.files ?? [""]).map((name) => join(home, engine.home, name))),
  ];
}

/** Whether `driver`'s engine has a sign-in file in `home`: an instance of it by key is refused in server mode, as its box
 * would show the file beside the key (Task 16 passes this as serverModeRefusalOf's loginFilePresent). */
export function signInFilePresent(driver: string, home: string, fs: Pick<SignInFiles, "isFile" | "isDirectory"> = files): boolean {
  return engineSignInFiles(driver, home).some((path) => fs.isFile(path) || fs.isDirectory(path));
}

/** The sign-in file that keeps `driver` out of server mode, as a person would write it (`~/...`): a path, never a byte of it. */
export function signInFileShown(driver: string, home: string, fs: Pick<SignInFiles, "isFile" | "isDirectory"> = files): string | undefined {
  const found = engineSignInFiles(driver, home).find((path) => fs.isFile(path) || fs.isDirectory(path));
  return found && `~/${relative(home, found)}`;
}

type Placed = ReadonlyArray<{ source: string; target: string }>;

/** Server mode, a box in an audience's engine home (BoxRequest.home): of the engines' sign-ins it gets only its own
 * engine's, none where the spawn names no engine. `shared` and `signInFolders` come back as that subset, and `masks`
 * covers what the home already keeps of the others' (copies, links): in the box only, nothing on disk changes.
 * Security: a whole folder is covered, not the file, because a later sign-in copy is renamed over the old one
 * (engine-homes/sign-ins.ts), which would lift a file's mask in a box that is still running. */
export function engineHomeSignIns(input: { home: string; env: Record<string, string | undefined>; engine?: string | null; shared?: Placed; signInFolders?: Placed }, fs: SignInFiles = files): { shared: Placed; signInFolders: Placed; masks: SignInMasks } {
  const home = resolve(input.home);
  const own = new Set<string>();
  const others: Array<{ folder: string; file: string }> = [];
  for (const folder of ENGINE_FOLDERS) {
    const named = folder.env ? input.env[folder.env] : undefined;
    const elsewhere = named && isAbsolute(named) ? resolve(named) : null;
    const bases = new Set([join(home, folder.home), ...(elsewhere ? [elsewhere] : [])]);
    const xdg = folder.env?.startsWith("XDG_") === true;
    // A folder several programs share (HOME itself, an XDG one) is covered only as far as the engine's own subfolder.
    const wide = folder.home === "" || xdg;
    for (const base of bases) {
      // As in signInMasks: an engine reads the folder its environment names, so what an earlier sign-in left at the
      // default place is not its own. A shared XDG folder is read at both.
      const read = elsewhere === null || base === elsewhere || xdg;
      for (const name of folder.shared) {
        const file = join(base, name);
        if (read && input.engine && folder.drivers.includes(input.engine)) own.add(file);
        else others.push({ folder: wide ? join(base, name.split("/")[0]!) : base, file });
      }
    }
  }
  const shared = (input.shared ?? []).filter((file) => own.has(resolve(file.target)));
  const signInFolders = (input.signInFolders ?? []).filter((folder) => [...own].some((file) => under(file, resolve(folder.target))));
  const kept = [...own, ...shared.map((file) => resolve(file.target))];
  const sources = new Map((input.shared ?? []).map((file) => [resolve(file.target), file.source]));
  const folders = new Set<string>(), hidden = new Set<string>(), masked = new Set<string>();
  const inside = (path: string) => path !== home && under(path, home);
  for (const { folder, file } of others) {
    if (own.has(file) || !inside(file)) continue;
    const source = sources.get(file);
    if (!fs.isFile(file) && !fs.isDirectory(folder) && !(source && fs.isFile(source))) continue;
    // A link out of the home shows nothing: the box mounts no other engine's sign-in.
    const real = fs.realpath(folder) ?? folder;
    if (!inside(real)) continue;
    if (kept.some((path) => under(path, real))) { if (fs.isFile(file)) masked.add(file); } else hidden.add(real);
    // Every folder above is a mount point too, so a bot cannot rename one away with what it holds.
    for (let parent = dirname(real); inside(parent); parent = dirname(parent)) folders.add(parent);
  }
  return {
    shared, signInFolders,
    masks: {
      folders: [...folders].sort((a, b) => a.split(sep).length - b.split(sep).length || a.localeCompare(b)),
      own: [], masked: [...masked], hidden: [...hidden],
    },
  };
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

/** `serverMode` also masks every SERVER_MODE_SIGN_INS file and folder, and Claude's settings, in every box. Only paths that exist now: bubblewrap makes a missing mount target, which in a read-write HOME would leave an empty
 * sign-in file on the server's own disk. Real paths, so a link into HOME is masked where it points; returned under HOME
 * as the box has it. */
export function signInMasks(input: { home: string; dataDir: string; env: Record<string, string | undefined>; engine?: string | null; serverMode?: boolean }, fs: SignInFiles = files): SignInMasks {
  const home = fs.realpath(input.home) ?? resolve(input.home), dataDir = fs.realpath(input.dataDir) ?? resolve(input.dataDir);
  const spawnHome = input.env.HOME && isAbsolute(input.env.HOME) ? input.env.HOME : input.home;
  const lexical = (path: string) => under(resolve(path), resolve(input.home)) ? join(home, relative(resolve(input.home), resolve(path))) : resolve(path);
  const inHome = (path: string) => under(path, home) && !under(path, dataDir);
  const defaults = ENGINE_FOLDERS.flatMap((folder) => folder.shared.map((name) => join(home, folder.home, name)));
  const serverMode = input.serverMode ? serverModeSignIns(home) : { files: [], folders: [] };
  const outside = serverMode.files;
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
  const hidden = [...SERVER_ONLY_HOME_FOLDERS.map((name) => join(home, name)), ...serverMode.folders]
    .map((path) => fs.realpath(path)).filter((path): path is string => path !== null && inHome(path) && fs.isDirectory(path));
  // Claude's settings: in HOME as a masked file, and in a CLAUDE_CONFIG_DIR elsewhere wherever the box has that folder.
  const elsewhere: string[] = [];
  if (input.serverMode) {
    const configDir = input.env.CLAUDE_CONFIG_DIR && isAbsolute(input.env.CLAUDE_CONFIG_DIR) ? resolve(input.env.CLAUDE_CONFIG_DIR) : null;
    for (const path of [join(spawnHome, ".claude"), join(home, ".claude"), ...(configDir ? [configDir] : [])].flatMap((dir) => CLAUDE_SETTINGS_FILES.map((name) => join(dir, name)))) {
      const real = fs.realpath(path);
      if (!real || !fs.isFile(real)) continue;
      if (inHome(real)) { aliases.add(lexical(path)); if (!masked.includes(real)) masked.push(real); continue; }
      for (const target of new Set([resolve(path), real])) if (!elsewhere.includes(target)) elsewhere.push(target);
    }
  }
  // Security: every folder between HOME and a sign-in, and between HOME and each name it is reached by, is a mount point
  // too, so a bot cannot rename one away and leave the file at a path the next box does not mask.
  const folders = new Set<string>();
  for (const file of [...own, ...masked, ...hidden, ...[...aliases].filter(inHome)]) {
    for (let folder = dirname(file); folder !== home && under(folder, home); folder = dirname(folder)) if (fs.isDirectory(folder)) folders.add(folder);
  }
  const inBox = (path: string) => join(resolve(input.home), relative(home, path));
  return {
    folders: [...folders].sort((a, b) => a.split(sep).length - b.split(sep).length || a.localeCompare(b)).map(inBox),
    own: own.map(inBox), masked: masked.map(inBox), hidden: hidden.map(inBox),
    ...(elsewhere.length ? { elsewhere } : {}),
  };
}
