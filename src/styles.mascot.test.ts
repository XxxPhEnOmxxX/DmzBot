// The mascot CSS in styles.css was left without a consumer when the mascot became vector-drawn by the components.
// Every `.mascot-*` class, `@keyframes mascot-*`, `--mascot-*` and `--color-mascot-line` kept in the stylesheet must
// still be used: a class by a source file, a keyframe or variable by another rule (or a source file).
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const stylesPath = join(root, "src/styles.css");
const css = readFileSync(stylesPath, "utf8");

const SOURCE = /\.(ts|tsx|cjs|js|mjs|html|css)$/;
const SKIPPED_DIRS = new Set(["node_modules", "dist", "dist-server", "dist-native", "dist-electron", "dist-companion", ".git", ".claude"]);

function sources(dir: string): Array<{ path: string; text: string }> {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return SKIPPED_DIRS.has(entry.name) ? [] : sources(path);
    return SOURCE.test(entry.name) && path !== stylesPath ? [{ path, text: readFileSync(path, "utf8") }] : [];
  });
}

const others = ["src", "electron", "shared", "companion", "server"].flatMap((dir) => sources(join(root, dir)));
const escape = (name: string) => name.replace(/[.*+?^${}()|[\]\\-]/g, "\\$&");
// A name inside a path ("./mascot-motion", "components/mascot-clock") is a module, not a class.
const usedBySource = (name: string) => new RegExp(`(?<![\\w./-])${escape(name)}(?![\\w-])`);
const definitions = (pattern: RegExp) => [...new Set([...css.matchAll(pattern)].map((match) => match[1]!))];

const classes = definitions(/\.(mascot-[\w-]+)/g);
const keyframes = definitions(/@keyframes\s+(mascot-[\w-]+)/g);
const variables = definitions(/(--mascot-[\w-]+|--color-mascot-line)\s*:/g);

describe("the mascot CSS", () => {
  it("keeps a .mascot-* class only while a source file uses it", () => {
    const unused = classes.filter((name) => !others.some((file) => usedBySource(name).test(file.text)));
    expect(unused).toEqual([]);
  });

  it("keeps a @keyframes mascot-* only while something animates with it", () => {
    const unused = keyframes.filter((name) => {
      const animated = new RegExp(`animation(?:-name)?\\s*:[^;]*(?<![\\w-])${escape(name)}(?![\\w-])`);
      return !animated.test(css) && !others.some((file) => usedBySource(name).test(file.text));
    });
    expect(unused).toEqual([]);
  });

  it("keeps a --mascot-* variable and --color-mascot-line only while something reads them", () => {
    const unused = variables.filter((name) => {
      const read = new RegExp(`var\\(\\s*${escape(name)}\\b`);
      const utility = new RegExp(`(?<![\\w-])${escape(name.replace(/^--color-/, ""))}(?![\\w-])`);
      return !read.test(css) && !others.some((file) => read.test(file.text) || (name.startsWith("--color-") && utility.test(file.text)));
    });
    expect(unused).toEqual([]);
  });
});
