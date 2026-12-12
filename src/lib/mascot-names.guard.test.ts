import { execFileSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// The mascot's internal names are Mascot*; the old product name must not come back as an identifier.
// Each pattern (POSIX extended, as git grep reads it) spells the old word with a character class so this file never matches itself.
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const SELF = "src/lib/mascot-names.guard.test.ts";
const SCANNED = ["src", "server", "shared", "packages", "electron"];

const OLD_NAMES: ReadonlyArray<readonly [string, string]> = [
  ["type and component names", "\\bM[a]us(Color|State|Motion|Expression|Avatar\\w*)\\b"],
  ["constants", "\\bM[A]US_[A-Z_]+\\b"],
  ["the color guard function", "\\bisM[a]usColor\\b"],
  ["the stacked avatars component and its helpers", "\\b(StackedM[a]uses|memberM[a]uses|hiddenM[a]us|withM[a]us|arrivingM[a]us)\\b"],
  ["the stacked avatars DOM attribute", "data-stacked-m[a]uses"],
  ["Copilot tool prefix", "\\bm[a]us_(browser|computer|\\$\\{)"],
];

function git(args: string[]): string {
  try {
    return execFileSync("git", args, { cwd: ROOT, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  } catch (error) {
    // git grep exits 1 when nothing matches.
    if ((error as { status?: number }).status === 1) return "";
    throw error;
  }
}

describe("mascot names", () => {
  it("use Mascot*, never the old Maus* identifiers", { timeout: 60_000 }, () => {
    expect(git(["ls-files", "--", ...SCANNED]).split("\n").length).toBeGreaterThan(300);
    const found = OLD_NAMES.flatMap(([label, pattern]) =>
      git(["grep", "-l", "-I", "-E", pattern, "--", ...SCANNED, `:!${SELF}`]).split("\n").filter(Boolean).map((file) => `${file}: ${label}`));
    expect(found).toEqual([]);
  });

  it("the patterns catch the old names and leave prose and the new names alone", () => {
    const hits = (text: string) => OLD_NAMES.filter(([, pattern]) => new RegExp(pattern).test(text)).length;
    const M = "Ma" + "us";
    for (const sample of [`${M}Color`, `${M}AvatarHandle`, `${M.toUpperCase()}_COLOR_NAMES`, `is${M}Color(x)`, `Stacked${M}es`, `hidden${M}`, `data-stacked-${M.toLowerCase()}es`, `${M.toLowerCase()}_browser`, `\`${M.toLowerCase()}_\${name}\``]) {
      expect(hits(sample), sample).toBeGreaterThan(0);
    }
    for (const sample of ["MascotColor", "MASCOT_COLORS", "StackedMascots", "dmz_browser", `${M} release notes`, `C:\\Users\\${M}\\x`, `as${M}`, `${M}Bodies`]) {
      expect(hits(sample), sample).toBe(0);
    }
  });
});
