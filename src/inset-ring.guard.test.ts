// This theme has a colour named `inset`, so `ring-inset` paints the ring in it and the accent or focus colour beside it
// is lost (2026-12-29-36). On focus use inset-ring; elsewhere an outline with a negative offset.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const SRC = import.meta.dirname;
const lines = (readdirSync(SRC, { recursive: true }) as string[])
  .filter((file) => /\.tsx?$/.test(file) && !/\.test\.tsx?$/.test(file))
  .flatMap((file) => readFileSync(join(SRC, file), "utf8").split("\n").map((text, at) => ({ at: `${file}:${at + 1}`, text })));

describe("a mark drawn inside its box", () => {
  it("is never a ring-inset with the accent or the focus colour", () => {
    expect(lines.filter(({ text }) => /\bring-inset\b/.test(text) && /\bring-(accent|focus)\b/.test(text)).map(({ at }) => at)).toEqual([]);
  });
});
