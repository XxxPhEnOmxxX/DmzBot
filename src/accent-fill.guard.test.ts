// The brand blue never carries white text (DESIGN.md): a primary action is `ui-button ui-button-primary`, and what else
// sits on an accent fill is `text-accent-ink`.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

const ROOT = new URL("../", import.meta.url);
const ACCENT = /(?<![\w-])bg-accent(?![\w/-])/;
const WHITE = /(?<![\w-])text-white(?![\w/-])/;

it("writes no white text on an accent fill", () => {
  const files = execFileSync("git", ["ls-files", "-co", "--exclude-standard", "src/*.tsx"], { cwd: ROOT, encoding: "utf8" }).split("\n").filter(Boolean);
  const found = files.flatMap((file) => readFileSync(new URL(file, ROOT), "utf8").split("\n")
    .flatMap((line, at) => (line.match(/"[^"]*"|'[^']*'|`[^`]*`/g) ?? []).some((literal) => ACCENT.test(literal) && WHITE.test(literal)) ? [`${file}:${at + 1}`] : []));
  expect(found).toEqual([]);
});
