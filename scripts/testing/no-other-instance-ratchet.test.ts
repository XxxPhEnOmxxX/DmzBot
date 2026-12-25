// 2026-12-25-04, ADR 0029: one installation does not talk to another. The teammate on another server is gone, with its
// route, its hand-off and its screen; nothing names it again.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = join(import.meta.dirname, "..", "..");
const NAMED = /remote[-_ ]?teammate|remoteHandoff|\bREMOTE_PREFIX\b/i;
const SCANNED = /^(server|shared|src|scripts)\/.*\.(ts|tsx|mts|mjs|json)$/;
// The two that prove it is gone name it.
const MAY_NAME_IT = new Set(["scripts/testing/no-other-instance-ratchet.test.ts", "server/no-other-instance.e2e.test.ts"]);

describe("no teammate on another installation", () => {
  it("is named nowhere in server/, shared/, src/ or scripts/", () => {
    const files = execFileSync("git", ["ls-files", "server", "shared", "src", "scripts"], { cwd: ROOT, encoding: "utf8" }).split("\n").filter(Boolean);
    const found = files
      .filter((file) => SCANNED.test(file) && !MAY_NAME_IT.has(file) && existsSync(join(ROOT, file)))
      .flatMap((file) => {
        const hits = readFileSync(join(ROOT, file), "utf8").split("\n").filter((line) => NAMED.test(line)).length;
        return hits ? [`${file}: ${hits}`] : [];
      });
    expect(found).toEqual([]);
  });
});
