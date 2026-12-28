import { spawnSync } from "node:child_process";
import { closeSync, existsSync, mkdirSync, mkdtempSync, openSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { removeTempDir } from "./cleanup.ts";
import { formatLeakReport, isAlive, leakReport, removeRunRoot, runRootIn, setupRunRoot, SKIPPED_SUITES, skippedReport, sweepRunRoots } from "./global-setup.ts";

const bases: string[] = [];
afterEach(async () => { for (const base of bases.splice(0)) await removeTempDir(base); });

function base(): string {
  const dir = mkdtempSync(join(tmpdir(), "dmz-global-setup-"));
  bases.push(dir);
  return dir;
}

function folder(parent: string, name: string, bytes = 0): string {
  const dir = join(parent, name);
  mkdirSync(dir, { recursive: true });
  if (bytes) writeFileSync(join(dir, "data.bin"), Buffer.alloc(bytes));
  return dir;
}

describe("the run root", () => {
  it("is dv-<pid> under the base it is given", () => {
    expect(runRootIn("/base", 42)).toBe(join("/base", "dv-42"));
  });

  it("starts empty even when an earlier run with the same pid left it full", async () => {
    const dir = base();
    const stale = folder(runRootIn(dir), "bot-link-cloud-AbCdEf", 10);
    await setupRunRoot(dir, () => {});
    expect(existsSync(runRootIn(dir))).toBe(true);
    expect(existsSync(stale)).toBe(false);
  });

  it("lands inside a temp folder the environment already named", () => {
    const dir = base();
    const entry = new URL("./global-setup.ts", import.meta.url).href;
    const child = spawnSync(process.execPath, ["--input-type=module", "-e", `import { testTempRoot } from ${JSON.stringify(entry)}; console.log(testTempRoot());`],
      { env: { ...process.env, TEMP: dir, TMP: dir, TMPDIR: dir }, encoding: "utf8" });
    const root = child.stdout.trim();
    expect(root.startsWith(dir), child.stderr).toBe(true);
    expect(basename(root)).toMatch(/^dv-\d+$/);
  });
});

describe("the sweep of earlier runs", () => {
  it("removes the dv-<pid> folders whose process is gone and nothing else", async () => {
    const dir = base();
    const dead = folder(dir, "dv-111", 5), alive = folder(dir, "dv-222", 5);
    const notRoots = ["dv-abc", "dv-333-extra", "bot-link-cloud-AbCdEf", "dv-"].map((name) => folder(dir, name, 5));
    const file = join(dir, "dv-444");
    writeFileSync(file, "a file, not a folder");

    const removed = await sweepRunRoots(dir, (pid) => pid === 222);

    expect(removed).toEqual([dead]);
    expect(existsSync(dead)).toBe(false);
    for (const kept of [alive, file, ...notRoots]) expect(existsSync(kept), kept).toBe(true);
  });

  it("knows this process is alive and one that has exited is not", () => {
    expect(isAlive(process.pid)).toBe(true);
    const gone = spawnSync(process.execPath, ["-e", ""]);
    expect(isAlive(gone.pid)).toBe(false);
  });

  it("is part of the setup, and the teardown leaves the other runs' folders alone", async () => {
    const dir = base();
    const dead = folder(dir, "dv-111", 5), alive = folder(dir, "dv-222", 5);
    const teardown = await setupRunRoot(dir, () => {}, (pid) => pid === 222);
    expect(existsSync(dead)).toBe(false);
    await teardown();
    expect(existsSync(runRootIn(dir))).toBe(false);
    expect(existsSync(alive)).toBe(true);
  });
});

describe("the removal of the run root", () => {
  it("removes the folder even though a file in it is held and let go a moment later", async () => {
    const dir = base();
    const root = folder(dir, "dv-555");
    const held = join(folder(root, "bot-link-cloud-AbCdEf"), "runtime.db");
    writeFileSync(held, "db");
    const handle = openSync(held, "r");
    setTimeout(() => closeSync(handle), 300);

    await removeRunRoot(root);

    expect(existsSync(root)).toBe(false);
  });

  it("refuses a folder that is not a run root", async () => {
    const dir = base();
    const other = folder(dir, "important", 5);
    await expect(removeRunRoot(other)).rejects.toThrow(/run root/);
    expect(existsSync(other)).toBe(true);
  });
});

describe("the report of what the tests left", () => {
  function left() {
    const root = folder(base(), "dv-1");
    for (const name of ["bot-link-cloud-AbCdEf", "bot-link-cloud-GhIjKl", "bot-link-cloud-MnOpQr"]) folder(root, name, 1024);
    folder(root, "room-reads-StUvWx", 2 * 1024 * 1024);
    // The cache setup.ts shares among the run's workers is not something a test left.
    folder(root, "dmz-node-compile-cache", 4096);
    return root;
  }

  it("counts the folders and their bytes by the prefix mkdtemp was given, the most numerous first", () => {
    expect(leakReport(left())).toEqual([
      { prefix: "bot-link-cloud-", count: 3, bytes: 3 * 1024 },
      { prefix: "room-reads-", count: 1, bytes: 2 * 1024 * 1024 },
    ]);
  });

  it("prints one line a prefix, at most ten, and nothing when nothing was left", () => {
    expect(formatLeakReport(leakReport(left()))).toEqual([
      "tests left 4 folders (2.0 MB) in the temp root:",
      "  3 × bot-link-cloud-  0.0 MB",
      "  1 × room-reads-  2.0 MB",
    ]);
    const many = Array.from({ length: 12 }, (_, i) => ({ prefix: `p${i}-`, count: 12 - i, bytes: 0 }));
    expect(formatLeakReport(many)).toHaveLength(1 + 10 + 1);
    expect(formatLeakReport(many).at(-1)).toBe("  and 2 more prefixes");
    expect(formatLeakReport([])).toEqual([]);
  });

  it("is printed by the teardown, which then removes the root", async () => {
    const dir = base();
    const lines: string[] = [];
    const teardown = await setupRunRoot(dir, (line) => lines.push(line));
    folder(runRootIn(dir), "dmz-media-router-AbCdEf", 10);
    await teardown();
    expect(lines.join("\n")).toContain("dmz-media-router-");
    expect(existsSync(runRootIn(dir))).toBe(false);
  });
});

describe("the suites that prove a protection and skipped", () => {
  it("are counted once each at the end of the run, with the reason, and nothing is said when none skipped", async () => {
    const dir = base(), said: string[] = [];
    const teardown = await setupRunRoot(dir, (line) => said.push(line));
    expect(skippedReport(runRootIn(dir))).toEqual([]);
    const line = (suite: string) => `${JSON.stringify({ suite, why: "no box here" })}\n`;
    writeFileSync(join(runRootIn(dir), SKIPPED_SUITES), line("a.linux.test.ts") + line("a.linux.test.ts") + line("b.linux.test.ts"));
    await teardown();
    expect(said).toEqual(["2 box suites skipped, so what they protect was NOT proven:", "  a.linux.test.ts: no box here", "  b.linux.test.ts: no box here"]);
  });
});
