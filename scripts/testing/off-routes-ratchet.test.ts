// 2026-12-14-26, 7-C2b: a route the server gates `off` (route-permissions.ts) answers nobody, so the web client must not
// call it. Each file below still names one; the list only goes down: remove a file here when it stops, never add one.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = join(import.meta.dirname, "..", "..");
const SKIPPED = /\.(test|dom\.test|e2e\.test)\.tsx?$|-preview\.tsx$|\.d\.ts$/;

/** Files of src/ that still call a route gated `off`. The count only falls. */
const STILL_CALLING = new Set<string>([
  "src/lib/phones.ts",
  "src/lib/use-devices.ts",
  "src/components/SimpleHelperIntro.tsx",
  "src/components/devices/AccessList.tsx",
  "src/components/devices/ShareComputer.tsx",
  "src/components/browser/PasskeyNotice.tsx",
]);

/** The routes of the phone and the pairing that the table gates `off` (other `off` routes belong to other changes). */
const OF_THE_PHONE = new Set(["/api/workspace-backup", "/api/auth/pair", "/api/pair", "/api/auth/pairing", "/api/shared-computers", "/api/phones", "/api/usb-phones"]);

/** `off("/api/x/*", ...)` lines of the route table, as prefixes (a trailing `/*` means the path below it). */
function offPrefixes(): string[] {
  const source = readFileSync(join(ROOT, "server/identity/route-permissions.ts"), "utf8");
  return [...source.matchAll(/^\s*off\("(\/api\/[^"]+)"/gm)].map((match) => match[1]!.replace(/\/\*$/, "")).filter((prefix) => OF_THE_PHONE.has(prefix));
}

const names = (literal: string, prefix: string) => literal === prefix || /^[/?#$`]/.test(literal.slice(prefix.length)) && literal.startsWith(prefix);

describe("the web client and the routes gated off", () => {
  it("reads the off routes of the table", () => {
    const prefixes = offPrefixes();
    expect(prefixes).toContain("/api/phones");
    expect(prefixes).toContain("/api/shared-computers");
    expect(prefixes.sort()).toEqual([...OF_THE_PHONE].sort());
  });

  it("calls none from src/, but the files still listed here", () => {
    const prefixes = offPrefixes();
    const files = execFileSync("git", ["ls-files", "src"], { cwd: ROOT, encoding: "utf8" }).split("\n")
      .filter((file) => /\.tsx?$/.test(file) && !SKIPPED.test(file));
    const calling = new Set<string>();
    for (const file of files) {
      const source = readFileSync(join(ROOT, file), "utf8");
      for (const match of source.matchAll(/["'`](\/api\/[^"'`\s]*)/g)) {
        if (prefixes.some((prefix) => names(match[1]!, prefix))) calling.add(file);
      }
    }
    const found = [...calling].sort();
    expect(found.filter((file) => !STILL_CALLING.has(file)), "a new call to a route gated off").toEqual([]);
    expect([...STILL_CALLING].filter((file) => !calling.has(file)).sort(), "no longer calls one: drop it from STILL_CALLING").toEqual([]);
  });
});
