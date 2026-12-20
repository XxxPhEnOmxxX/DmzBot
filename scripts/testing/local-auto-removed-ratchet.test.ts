// 2026-12-14-26, retiredPlace: a server has no computer of its own, so nothing asks to confirm Auto on "this computer".
// Neither the warning nor the flag the client sent with it is left in the interface.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = join(import.meta.dirname, "..", "..");
const NAMES = /LocalComputerAutoWarning|acknowledgeLocalAuto/;

describe("no Auto-on-this-computer confirmation", () => {
  it("is named nowhere in the interface", () => {
    const files = execFileSync("git", ["ls-files", "src"], { cwd: ROOT, encoding: "utf8" }).split("\n")
      .filter((file) => /\.tsx?$/.test(file) && !/\.test\.tsx?$/.test(file) && existsSync(join(ROOT, file)));
    expect(files.filter((file) => NAMES.test(readFileSync(join(ROOT, file), "utf8")))).toEqual([]);
  });
});
