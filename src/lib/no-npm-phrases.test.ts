import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

// DmzBot is not on npm (ADR 0009 and 2026-12-14-04/05): no sentence the interface or the CLI shows may send a person to
// `npx dmzbot` or `npm install -g dmzbot`. The checkout runs `pnpm dmz`; the image runs `dmzbot`.

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const PHRASE = /npx dmzbot|npm (?:install|i) -g dmzbot/;
const SOURCE = /\.(?:tsx?|mjs|json)$/;
const TEST = /\.(?:test|spec)\.|[\\/]__tests__[\\/]/;

// Keyed by file, so a stale entry fails instead of silently widening what is allowed.
const allowed: Array<{ file: string; why: string }> = [
  { file: "server/cli-invocation.ts", why: "detects a CLI started from an npx cache and names it; it is how the CLI recognises npx, not a sentence for the person" },
  { file: "server/environment.ts", why: "reads that same prefix to classify the install as npx; not a sentence for the person" },
  { file: "src/components/devices/PairCodePanel.tsx", why: "2026-12-14-11 removes the Tailscale command and its panel; this line goes with it" },
];

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (entry.name === "node_modules") return [];
    const path = join(dir, entry.name);
    return entry.isDirectory() ? walk(path) : [path];
  });
}

const files = [...walk(join(root, "src")), ...walk(join(root, "server"))]
  .filter((path) => SOURCE.test(path) && !TEST.test(path))
  .map((path) => ({ file: relative(root, path).split(sep).join("/"), text: readFileSync(path, "utf8") }));

it("no sentence of the interface, the CLI or a catalog tells a person to run npx dmzbot or npm install -g dmzbot", () => {
  const offenders = files
    .filter(({ file, text }) => PHRASE.test(text) && !allowed.some((entry) => entry.file === file))
    .map(({ file, text }) => `${file}: ${text.split("\n").filter((line) => PHRASE.test(line)).map((line) => line.trim().slice(0, 100)).join(" | ")}`);
  expect(offenders).toEqual([]);
});

it("every allowed file still holds the phrase, so the list cannot grow stale", () => {
  const stale = allowed.filter((entry) => !files.some(({ file, text }) => file === entry.file && PHRASE.test(text))).map((entry) => entry.file);
  expect(stale).toEqual([]);
  expect(allowed.every((entry) => entry.why.length > 20)).toBe(true);
});

it("looks at the catalogs too", () => {
  expect(files.map(({ file }) => file)).toEqual(expect.arrayContaining(["src/locales/en.json", "src/locales/pt-br.json", "server/cli-usage.ts"]));
});
