// Finding and running GitHub CLI for the sign-in (sign-in.ts): the app's pinned copy (gh-release.ts), downloaded and
// checked on the first sign-in that needs it.
// Security: gh keeps a sign-in in the OS credential store under one name whatever its config folder, and its login and
// logout delete entries there. DmzBot's runs therefore get a private HOME (macOS finds no login keychain through it), a
// D-Bus session address that leads nowhere (godbus uses a set address as it is, and without one it would find
// /run/user/<uid>/bus by the uid: the host's Secret Service) and `--insecure-storage`, so the token is only ever in the
// private config folder; and they never run `gh auth logout` (sign-in.ts deletes the folder instead).
import { spawn, execFile, type ChildProcess } from "node:child_process";

import { installStandaloneEngine, standaloneCurrentVersion, type StandaloneInstallOptions } from "../engine-standalone.ts";
import { GH_STANDALONE } from "./gh-release.ts";
import { parseGhVersion, versionAtLeast } from "./gh-output.ts";

/** From here gh takes `--expiring=false`, which asks GitHub for a token that does not expire. */
const EXPIRING_FLAG_FROM = [2, 103, 0] as const;
const OUTPUT_MAX = 64 * 1024;
export const GH_CALL_TIMEOUT_MS = 30_000;

export interface GhRun { code: number; stdout: string; stderr: string }
export interface GhChild {
  stdout: NodeJS.ReadableStream;
  stderr: NodeJS.ReadableStream;
  once(event: "close", listener: (code: number | null) => void): unknown;
  once(event: "error", listener: (error: Error) => void): unknown;
  kill(signal?: NodeJS.Signals): boolean;
}

/** Everything sign-in.ts asks of the machine, so its tests can stand a fake gh in. */
export interface GhTools {
  version(file: string): Promise<[number, number, number] | null>;
  /** The app's pinned copy when it is installed and checked in this run, without downloading. */
  pinnedReady(): string | null;
  /** The app's folder names the pinned version as installed (not checked): a sign-in would not download. */
  pinnedOnDisk(): boolean;
  /** The app's pinned copy, downloading and checking it when needed. */
  install(): Promise<string>;
  spawn(file: string, args: readonly string[], env: Record<string, string>): GhChild;
  run(file: string, args: readonly string[], env: Record<string, string>, timeoutMs?: number): Promise<GhRun>;
}

/** gh's `auth login` for DmzBot's own sign-in. */
export function loginArgs(version: readonly number[] | null): string[] {
  return ["auth", "login", "--hostname", "github.com", "--git-protocol", "https", "--web", "--insecure-storage", "--clipboard=false",
    ...(versionAtLeast(version, EXPIRING_FLAG_FROM) ? ["--expiring=false"] : [])];
}

/** What the server passes on to DmzBot's own gh runs: where programs are, the proxy and certificate settings, and on
 * Windows what any program needs to start. Never a token (GH_TOKEN, GITHUB_TOKEN), a D-Bus address or the server's HOME. */
const PASSED = ["PATH", "LANG", "LC_ALL", "HTTPS_PROXY", "https_proxy", "HTTP_PROXY", "http_proxy", "NO_PROXY", "no_proxy", "ALL_PROXY", "all_proxy",
  "SSL_CERT_FILE", "SSL_CERT_DIR", "SystemRoot", "SYSTEMROOT", "windir", "ComSpec", "PATHEXT", "TEMP", "TMP", "TMPDIR"] as const;

/** The environment of DmzBot's own gh runs for one sign-in folder (`home` and `config` are private to it). */
export function ownGhEnv(folders: { home: string; config: string }, base: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform): Record<string, string> {
  const env: Record<string, string> = {};
  for (const name of PASSED) {
    const value = base[name];
    if (typeof value === "string" && value) env[name] = value;
  }
  if (!env.PATH) env.PATH = platform === "win32" ? "" : "/usr/local/bin:/usr/bin:/bin";
  Object.assign(env, {
    HOME: folders.home,
    GH_CONFIG_DIR: folders.config,
    XDG_CONFIG_HOME: `${folders.home}/.config`,
    XDG_DATA_HOME: `${folders.home}/.local/share`,
    XDG_STATE_HOME: `${folders.home}/.local/state`,
    XDG_CACHE_HOME: `${folders.home}/.cache`,
    XDG_RUNTIME_DIR: `${folders.home}/.run`,
    // A session bus address that leads nowhere: godbus takes a set address as it is, so the keyring is simply unavailable.
    // Unset, it would find the person's session bus at /run/user/<uid>/bus by the uid and reach their Secret Service.
    DBUS_SESSION_BUS_ADDRESS: `unix:path=${folders.home}/.run/no-bus`,
    GH_NO_UPDATE_NOTIFIER: "1",
    GH_NO_EXTENSION_UPDATE_NOTIFIER: "1",
    GH_TELEMETRY: "false",
    DO_NOT_TRACK: "1",
    GH_PROMPT_DISABLED: "1",
    GH_SPINNER_DISABLED: "1",
    NO_COLOR: "1",
    // gh asks git to use it as git's credential helper; that setting lands in this private HOME, never the person's.
    GIT_CONFIG_NOSYSTEM: "1",
  });
  if (platform === "win32") Object.assign(env, { USERPROFILE: folders.home, APPDATA: `${folders.home}\\AppData\\Roaming`, LOCALAPPDATA: `${folders.home}\\AppData\\Local` });
  return env;
}

export interface GhToolsOptions {
  dataDir: string;
  install?: StandaloneInstallOptions;
}

export function createGhTools(options: GhToolsOptions): GhTools {
  let pinned: string | null = null;
  const versions = new Map<string, Promise<[number, number, number] | null>>();
  const run = (file: string, args: readonly string[], env: Record<string, string>, timeoutMs = GH_CALL_TIMEOUT_MS) => new Promise<GhRun>((resolve) => {
    execFile(file, [...args], { env, timeout: timeoutMs, killSignal: "SIGKILL", maxBuffer: OUTPUT_MAX, windowsHide: true, encoding: "utf8" }, (error, stdout, stderr) => {
      const failed = error as (NodeJS.ErrnoException & { code?: number | string }) | null;
      resolve({ code: failed ? (typeof failed.code === "number" ? failed.code : 1) : 0, stdout: String(stdout ?? ""), stderr: String(stderr ?? "") });
    });
  });
  return {
    version(file) {
      let known = versions.get(file);
      if (!known) {
        known = run(file, ["--version"], { PATH: process.env.PATH ?? "", GH_NO_UPDATE_NOTIFIER: "1", ...(process.env.SystemRoot ? { SystemRoot: process.env.SystemRoot } : {}) }).then((result) => (result.code === 0 ? parseGhVersion(result.stdout) : null));
        versions.set(file, known);
      }
      return known;
    },
    pinnedReady: () => pinned,
    pinnedOnDisk: () => standaloneCurrentVersion(GH_STANDALONE, options.dataDir) === GH_STANDALONE.version,
    async install() {
      const installed = await installStandaloneEngine(GH_STANDALONE, { baseDir: options.dataDir, ...options.install });
      pinned = installed.executablePath;
      return pinned;
    },
    spawn(file, args, env) {
      const child: ChildProcess = spawn(file, [...args], { env, stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
      return child as unknown as GhChild;
    },
    run,
  };
}
