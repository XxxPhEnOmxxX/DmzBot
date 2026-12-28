// One temporary root per vitest run. vite.config.ts points TEMP, TMP and TMPDIR of the workers at it, so everything the
// tests (and the product code they exercise) make with os.tmpdir() lands in one folder, which this file removes when
// the run ends and sweeps when an earlier run was killed before it could.
import { lstatSync, mkdirSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";

import { removeTempDir } from "./cleanup.ts";

const RUN_ROOT = /^dv-(\d+)$/;
/** Made by setup.ts for the whole run, not by a test. */
/** One line for each suite that skipped though it proves a protection (real-box.ts), in the run's root. */
export const SKIPPED_SUITES = "dmz-skipped-suites";
const NOT_LEFT_BY_TESTS = new Set(["dmz-node-compile-cache", SKIPPED_SUITES]);
const REPORT_LINES = 10;

export interface LeakLine { prefix: string; count: number; bytes: number }

export function runRootIn(base: string, pid: number = process.pid): string {
  return join(base, `dv-${pid}`);
}

/** Inside the temp folder the environment already names (TEMP on Windows, TMPDIR elsewhere). */
export function testTempRoot(): string {
  return runRootIn(tmpdir());
}

export function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    // EPERM: the process exists and belongs to someone else.
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

/** Remove the roots of runs whose process is gone. Only folders named dv-<digits> are touched. */
export async function sweepRunRoots(base: string, alive: (pid: number) => boolean = isAlive): Promise<string[]> {
  const removed: string[] = [];
  let names: string[];
  try {
    names = readdirSync(base);
  } catch {
    return removed;
  }
  for (const name of names) {
    const match = RUN_ROOT.exec(name);
    if (!match || alive(Number(match[1]))) continue;
    const dir = join(base, name);
    try {
      if (!lstatSync(dir).isDirectory()) continue;
    } catch {
      continue;
    }
    await removeTempDir(dir);
    removed.push(dir);
  }
  return removed;
}

/** removeTempDir for a run root only; it warns on stderr and leaves the folder if something still holds it. */
export async function removeRunRoot(root: string): Promise<void> {
  if (!RUN_ROOT.test(basename(root))) throw new Error(`not a run root: ${root}`);
  await removeTempDir(root);
}

function bytesIn(path: string): number {
  let stat;
  try {
    stat = lstatSync(path);
  } catch {
    return 0;
  }
  if (!stat.isDirectory()) return stat.size;
  let total = 0;
  try {
    for (const name of readdirSync(path)) total += bytesIn(join(path, name));
  } catch {}
  return total;
}

/** What is still in the root, by the prefix mkdtemp was given (its six random characters dropped), the most numerous first. */
export function leakReport(root: string): LeakLine[] {
  const byPrefix = new Map<string, LeakLine>();
  let names: string[] = [];
  try {
    names = readdirSync(root);
  } catch {}
  for (const name of names) {
    if (NOT_LEFT_BY_TESTS.has(name)) continue;
    const prefix = name.length > 6 && /[A-Za-z0-9]{6}$/.test(name) ? name.slice(0, -6) : name;
    const line = byPrefix.get(prefix) ?? { prefix, count: 0, bytes: 0 };
    line.count += 1;
    line.bytes += bytesIn(join(root, name));
    byPrefix.set(prefix, line);
  }
  return [...byPrefix.values()].sort((a, b) => b.count - a.count || b.bytes - a.bytes || a.prefix.localeCompare(b.prefix));
}

const megabytes = (bytes: number) => `${(bytes / (1024 * 1024)).toFixed(1)} MB`;

export function formatLeakReport(lines: LeakLine[]): string[] {
  if (!lines.length) return [];
  const folders = lines.reduce((sum, line) => sum + line.count, 0);
  const bytes = lines.reduce((sum, line) => sum + line.bytes, 0);
  const out = [`tests left ${folders} folders (${megabytes(bytes)}) in the temp root:`];
  for (const line of lines.slice(0, REPORT_LINES)) out.push(`  ${line.count} × ${line.prefix}  ${megabytes(line.bytes)}`);
  if (lines.length > REPORT_LINES) out.push(`  and ${lines.length - REPORT_LINES} more prefixes`);
  return out;
}

export function skippedReport(root: string): string[] {
  let text = "";
  try { text = readFileSync(join(root, SKIPPED_SUITES), "utf8"); } catch {}
  const lines = [...new Set(text.split("\n").filter(Boolean))].map((line) => JSON.parse(line) as { suite: string; why: string });
  return lines.length ? [`${lines.length} box suites skipped, so what they protect was NOT proven:`, ...lines.map(({ suite, why }) => `  ${suite}: ${why}`)] : [];
}

/** Create the run's root under `base` (clearing one a dead run with this pid left) and return the teardown. */
export async function setupRunRoot(
  base: string,
  log: (line: string) => void = (line) => process.stderr.write(`${line}\n`),
  alive: (pid: number) => boolean = isAlive,
): Promise<() => Promise<void>> {
  await sweepRunRoots(base, (pid) => pid !== process.pid && alive(pid));
  const root = runRootIn(base);
  mkdirSync(root, { recursive: true });
  return async () => {
    for (const line of [...formatLeakReport(leakReport(root)), ...skippedReport(root)]) log(line);
    await removeRunRoot(root);
  };
}

export default function setup(): Promise<() => Promise<void>> {
  return setupRunRoot(tmpdir());
}
