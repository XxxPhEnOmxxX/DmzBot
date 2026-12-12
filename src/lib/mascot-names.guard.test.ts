import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// The mascot's internal names are Mascot*; the old product name must not come back as an identifier.
// Each pattern spells the old word with a character class so this file never matches itself.
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const SELF = "src/lib/mascot-names.guard.test.ts";
const SCANNED = ["src", "server", "shared", "packages", "electron"];
const TEXT_FILE = /\.(?:tsx?|mts|cts|jsx?|mjs|cjs|css|json|md)$/;

const OLD_NAMES: ReadonlyArray<readonly [string, RegExp]> = [
  ["Maus* type and component names", /\bM[a]us(?:Color|State|Motion|Expression|Avatar\w*)\b/],
  ["MAUS_* constants", /\bM[A]US_[A-Z_]+\b/],
  ["isMausColor", /\bisM[a]usColor\b/],
  ["StackedMauses and its helpers", /\b(?:StackedM[a]uses|memberM[a]uses|hiddenM[a]us|withM[a]us|arrivingM[a]us)\b/],
  ["data-stacked-mauses attribute", /data-stacked-m[a]uses/],
  ["maus_ Copilot tool prefix", /\bm[a]us_(?:browser|computer|\$\{)/],
];

function trackedFiles(): string[] {
  const out = execFileSync("git", ["ls-files", "-z", "--", ...SCANNED], { cwd: ROOT, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  return out.split("\0").filter((path) => path && path !== SELF && TEXT_FILE.test(path));
}

describe("mascot names", () => {
  it("use Mascot*, never the old Maus* identifiers", { timeout: 60_000 }, () => {
    const files = trackedFiles();
    expect(files.length).toBeGreaterThan(300);
    const found: string[] = [];
    for (const file of files) {
      const text = readFileSync(join(ROOT, file), "utf8");
      for (const [label, pattern] of OLD_NAMES) if (pattern.test(text)) found.push(`${file}: ${label}`);
    }
    expect(found).toEqual([]);
  });

  it("the patterns catch the old names and leave prose and the new names alone", () => {
    const hits = (text: string) => OLD_NAMES.filter(([, pattern]) => pattern.test(text)).length;
    for (const sample of ["MausColor", "MausAvatarHandle", "MAUS_COLOR_NAMES", "isMausColor(x)", "StackedMauses", "hiddenMaus", "data-stacked-mauses", "maus_browser", "`maus_${name}`"]) {
      expect(hits(sample), sample).toBeGreaterThan(0);
    }
    for (const sample of ["MascotColor", "MASCOT_COLORS", "StackedMascots", "dmz_browser", "Maus release notes", "C:\\Users\\Maus\\x", "asMaus", "MausBodies"]) {
      expect(hits(sample), sample).toBe(0);
    }
  });
});
