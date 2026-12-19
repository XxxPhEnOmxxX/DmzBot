// 2026-12-14-26, 4b.9: no Cloud home exists, so no turn is "driven by a guest" and no outside work is confined by it.
// What stays confined is a Bot API conversation (botApiThread). The words below named the Cloud guest and its outside fence.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = join(import.meta.dirname, "..", "..");
const GONE = /cloudGuestDriven|server\.outside\.|outsideWrite|OutsideWrite|outside-writes|outside-fence|OUTSIDE_STAYS_HERE|handsNoLevel|guestEngineRefusal/;
const SCANNED = /^(server|shared|scripts|packages|src)\/.*\.(ts|tsx|mts|json)$/;
const MAY_NAME_IT = new Set(["scripts/testing/cloud-guest-removed-ratchet.test.ts"]);

describe("no Cloud guest in the code", () => {
  it("is named nowhere in server/, shared/, scripts/, packages/ or src/", () => {
    const files = execFileSync("git", ["ls-files", "server", "shared", "scripts", "packages", "src"], { cwd: ROOT, encoding: "utf8" }).split("\n").filter(Boolean);
    const found = files
      .filter((file) => SCANNED.test(file) && !MAY_NAME_IT.has(file))
      .flatMap((file) => {
        const hits = readFileSync(join(ROOT, file), "utf8").split("\n").filter((line) => GONE.test(line)).length;
        return hits ? [`${file}: ${hits}`] : [];
      });
    expect(found).toEqual([]);
  });
});
