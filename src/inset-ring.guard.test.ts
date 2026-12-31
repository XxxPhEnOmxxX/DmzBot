// This theme has a colour named `inset`, so `ring-inset` paints the ring in it and the colour written beside it
// is lost (2026-12-29-36). On focus use inset-ring; elsewhere inset-ring, or an outline with a negative offset.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const SRC = import.meta.dirname;
const lines = (readdirSync(SRC, { recursive: true }) as string[])
  .filter((file) => /\.tsx?$/.test(file) && !/\.test\.tsx?$/.test(file))
  .flatMap((file) => readFileSync(join(SRC, file), "utf8").split("\n").map((text, at) => ({ at: `${file}:${at + 1}`, text })));

describe("a mark drawn inside its box", () => {
  it("is never a ring-inset", () => {
    expect(lines.filter(({ text }) => !text.trimStart().startsWith("//") && !text.trimStart().startsWith("/*"))
      .filter(({ text }) => /(?<![\w-])ring-inset(?![\w:-])/.test(text)).map(({ at }) => at)).toEqual([]);
  });
});
