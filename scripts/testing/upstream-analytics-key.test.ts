import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const ROOT = new URL("../../", import.meta.url);
const KEY = ["phc_m2hP39w8y2gLPvHg", "DvSXAu6xcZ3agjf4ruL56rGcMZEe"].join("");
// 06: the server's daily check-in
const ALLOWED = ["server/daily-checkin.ts"];

describe("the OpenMausBot usage-data key", () => {
  it("is sent from nowhere but the files an open change still detaches", () => {
    const files = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard"], { cwd: ROOT, encoding: "utf8" })
      .split("\n")
      .filter((file) => file && !/\.(png|jpe?g|gif|webp|ico|icns|woff2?|ttf|zip|gz|wasm|mp3|mp4|db)$/i.test(file));
    const holding = files.filter((file) => {
      try {
        return readFileSync(new URL(file, ROOT), "utf8").includes(KEY);
      } catch {
        return false;
      }
    });
    expect(holding.sort()).toEqual(ALLOWED);
  });
});
