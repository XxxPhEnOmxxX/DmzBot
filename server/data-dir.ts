import { mkdtempSync, realpathSync } from "node:fs";
import { homedir, tmpdir, userInfo } from "node:os";
import { join, resolve } from "node:path";

let home: string | undefined;

/** The home the data folder lives under. Under vitest, with HOME still the real one, a temp folder instead, so a test
 * never reads, migrates or deletes the person's own data. */
export function dataHome(): string {
  if (home !== undefined) return home;
  const real = homedir();
  home = process.env.VITEST !== undefined && real === userInfo().homedir ? mkdtempSync(join(tmpdir(), "dmz-test-home-")) : real;
  return home;
}

type Env = Record<string, string | undefined>;

/** Where defaultDataDir looks: the home the folder goes under and the account's own home. Tests give both. */
export interface DataHomes { under?: () => string; realHome?: () => string | null }

/** What marks this process as a test or a benchmark, if anything does. */
export function testRunSignal(env: Env): string | null {
  if (env.VITEST !== undefined) return "VITEST";
  if (env.NODE_ENV === "test") return "NODE_ENV=test";
  return env.DMZ_BENCH === "1" ? "DMZ_BENCH=1" : null;
}

function canonical(path: string): string {
  let real = resolve(path);
  try { real = realpathSync(real); } catch {}
  // macOS and Windows file systems fold case by default.
  return process.platform === "linux" ? real : real.toLowerCase();
}

/** The account's own home whatever HOME says; null where the account has no entry (some containers). */
function accountHome(): string | null {
  try { return userInfo().homedir; } catch { return null; }
}

/**
 * The data folder: DMZ_DATA_DIR, else `.dmzbot` under the home.
 * Security: a test or benchmark run (testRunSignal) with no DMZ_DATA_DIR never gets the person's own data folder. It
 * throws instead, since the folder is fixed when server/config.ts is first imported and a later assignment is ignored.
 */
export function defaultDataDir(env: Env = process.env, under: () => string = dataHome, realHome: () => string | null = accountHome): string {
  if (env.DMZ_DATA_DIR) return env.DMZ_DATA_DIR;
  const base = under();
  const signal = testRunSignal(env);
  if (signal) {
    const real = realHome();
    if (real && canonical(base) === canonical(real)) {
      throw new Error(`${signal} marks this as a test or benchmark run, and DMZ_DATA_DIR is not set: refusing to use the real data folder ${join(base, ".dmzbot")}. Set DMZ_DATA_DIR to a temp folder in the environment before the process starts; setting it inside the script is too late.`);
    }
  }
  return join(base, ".dmzbot");
}

/**
 * The data folder of `pnpm dev:server --server-mode` and `pnpm dev:seed`: DMZ_DATA_DIR, and nothing else.
 * Server mode converts the folder it opens for good, so these never fall back to the person's own `.dmzbot`; `command`
 * names the one refusing.
 */
export function devServerModeDataDir(env: Env, command: string): string {
  const dir = env.DMZ_DATA_DIR?.trim();
  if (dir) return dir;
  throw new Error(`${command} needs DMZ_DATA_DIR set to a data folder of its own, such as a temp folder: server mode converts the folder it opens, and the default ~/.dmzbot would not go back to local mode. Give pnpm dev:server --server-mode, pnpm dev:seed and pnpm dev the same DMZ_DATA_DIR.`);
}
