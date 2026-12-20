// 2026-12-14-26, passo 6: the desktop app is gone (decisions.md#sem-desktop-e-celular). This keeps it gone:
// (a) its folders and files stay out of the tree, (b) no code or manifest imports it, (c) no workflow brings back its
// packaging, (d) its message catalog (native.*) stays out of the language files, and (e) the readers of its bridge
// (`window.ogb`) only go down until passo 7 removes the last one.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = join(import.meta.dirname, "..", "..");
const tracked = (...roots: string[]): string[] =>
  execFileSync("git", ["ls-files", ...roots], { cwd: ROOT, encoding: "utf8" }).split("\n").filter(Boolean);
const read = (file: string): string => readFileSync(join(ROOT, file), "utf8");
const CODE = /\.(?:ts|tsx|mts|cts|mjs|cjs|js)$/;
const SELF = "scripts/testing/no-desktop-ratchet.test.ts";

/** The readers of the bridge that passo 7 still has to retire; the number only goes down. */
const BRIDGE_READERS = { occurrences: 34, files: 12 };

describe("the desktop app stays removed", () => {
  it("(a) leaves no electron/ folder, build/ folder or packaging file", () => {
    expect(tracked("electron", "build", "electron-builder.yml")).toEqual([]);
  });

  it("(b) is imported by no code and named by no manifest", () => {
    const importing = tracked("server", "shared", "packages", "src", "scripts", "evals", "apps")
      .filter((file) => CODE.test(file) && file !== SELF)
      .filter((file) => /(?:\bfrom\s+|\bimport\(\s*|\brequire\(\s*|\bimport\s+)["'](?:electron|electron-builder|electron-updater)(?:\/[^"']*)?["']/.test(read(file))
        || /(?:\bfrom\s+|\bimport\(\s*|\brequire\(\s*|\bvi\.mock\(\s*)["'](?:\.\.?\/)+electron\//.test(read(file)));
    expect(importing).toEqual([]);
    const manifest = JSON.parse(read("package.json")) as Record<string, unknown>;
    const declared = [...Object.keys((manifest.dependencies ?? {}) as object), ...Object.keys((manifest.devDependencies ?? {}) as object)]
      .filter((name) => /^electron(?:-|$)/.test(name));
    expect(declared).toEqual([]);
    expect(manifest.main).toBeUndefined();
    expect(Object.values((manifest.scripts ?? {}) as Record<string, string>).filter((line) => /\belectron(?:-builder)?\b|electron\//.test(line))).toEqual([]);
  });

  it("(c) brings back no desktop packaging in the workflows", () => {
    const back = tracked(".github")
      .filter((file) => /\.ya?ml$/.test(file))
      .filter((file) => /electron-builder|package-win|\bNSIS\b|windows-cua|electron-smokes/.test(read(file)));
    expect(back).toEqual([]);
  });

  it("(d) keeps the desktop's native.* messages out of the language files", () => {
    // Every translation key must exist in the English catalog (pnpm i18n:check), so this one file speaks for all.
    expect(Object.keys(JSON.parse(read("src/locales/en.json")) as object).filter((key) => key.startsWith("native."))).toEqual([]);
  });

  it("(e) reads the desktop bridge in no more places than passo 7 has left to retire", () => {
    const files = tracked("src").filter((file) => /\.(?:ts|tsx)$/.test(file) && !/\.d\.ts$|\.test\.|\.e2e\./.test(file));
    // Counts every `\bogb\b` outside previews and outside line comments and /** */ blocks (not only the literal `window.ogb`).
    const code = (file: string) => read(file).replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
    // src/lib/friendly-activity.ts names an MCP server "ogb": a tool name the bots see, not the bridge, and renaming it could change that name.
    const NOT_THE_BRIDGE = new Set(["src/lib/friendly-activity.ts"]);
    const per = files.filter((file) => !file.endsWith("-preview.tsx") && !NOT_THE_BRIDGE.has(file))
      .map((file) => [file, (code(file).match(/\bogb\b/g) ?? []).length] as const).filter(([, n]) => n > 0);
    const occurrences = per.reduce((sum, [, n]) => sum + n, 0);
    expect({ occurrences: Math.min(occurrences, BRIDGE_READERS.occurrences), files: Math.min(per.length, BRIDGE_READERS.files) })
      .toEqual({ occurrences, files: per.length });
    if (occurrences < BRIDGE_READERS.occurrences || per.length < BRIDGE_READERS.files) {
      throw new Error(`lower BRIDGE_READERS to ${JSON.stringify({ occurrences, files: per.length })}`);
    }
  });
});
