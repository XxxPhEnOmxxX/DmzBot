import { spawn, type ChildProcess } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { stopAfterTest } from "./ui-launcher.ts";

const DIRECTORY = dirname(fileURLToPath(import.meta.url));
const sleeper = () => spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "ignore" });
const gone = (child: ChildProcess) => child.exitCode !== null || child.signalCode !== null;

describe("what a UI launcher leaves behind", () => {
  let left: ChildProcess;
  // The first attempt fails after the launch, as a browser suite does; the retry starts its own.
  const attempts: ChildProcess[] = [];
  it("is stopped when its attempt ends, the failed one included", { retry: 1 }, () => {
    const child = sleeper();
    stopAfterTest(child);
    attempts.push(child);
    if (attempts.length === 1) throw new Error("the first attempt fails");
    left = child;
    expect(gone(attempts[0]!)).toBe(true);
  });
  it("is gone by the next test", () => {
    expect(gone(left)).toBe(true);
  });
});

describe("every suite that spawns the UI launcher", () => {
  // A retry overwrites a variable an afterAll holds, so the stop is tied to the attempt that spawned.
  it("stops it when the attempt ends", () => {
    const files = readdirSync(DIRECTORY).filter((name) => name.endsWith(".e2e.test.ts"));
    const launching = files.filter((name) => {
      const source = readFileSync(join(DIRECTORY, name), "utf8");
      return /\bspawn\(/.test(source) && /"ui", "launch"|\bCLI, "ui"|\blaunchUi\(/.test(source);
    });
    expect(launching.length).toBeGreaterThan(20);
    const without = launching.filter((name) => {
      const source = readFileSync(join(DIRECTORY, name), "utf8");
      return !/\bstopAfterTest\(|\bafterEach\(|\bfinally \{[^}]*waitForExit\(/.test(source);
    });
    expect(without).toEqual([]);
  });
});
