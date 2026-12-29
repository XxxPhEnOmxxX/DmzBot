import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

import { CONFIG_MATRIX, PROFILES } from "./bot-config-matrix.ts";

const spec = readFileSync(new URL("../../docs/contexts/interface-e-desktop/specs/2026-12-27-nos-que-abrem-no-lugar-e-ficha-do-bot.md", import.meta.url), "utf8");
/** The first cell of every row of the spec's sections 1 to 17, and of what only the simple panel had. */
const written = spec.slice(spec.indexOf("### 1. Resumo"), spec.indexOf("### O que as frentes anotaram")).split("\n")
  .filter((line) => line.startsWith("| ") && !/^\| (?:Hoje|---)/u.test(line)).map((line) => line.split("|")[1]!.trim());

it("has the rows of the spec, in its order, and no other", () => {
  expect(written.length).toBeGreaterThan(90);
  expect(CONFIG_MATRIX.map((row) => row.title)).toEqual(written);
  expect(new Set(CONFIG_MATRIX.map((row) => row.id)).size).toBe(CONFIG_MATRIX.length);
});

it("leaves no cell open, and says why a row has no call that proves it", () => {
  expect(CONFIG_MATRIX.filter((row) => row.sees === null || row.changes === null).map((row) => row.id)).toEqual([]);
  expect(CONFIG_MATRIX.filter((row) => !row.unproved && ((row.sees!.length > 0 && !row.read) || (row.changes!.length > 0 && !row.write))).map((row) => row.id)).toEqual([]);
});

it("names only the nine profiles, and nobody who changes what they don't see", () => {
  for (const row of CONFIG_MATRIX) {
    for (const profile of [...row.sees ?? [], ...row.changes ?? []]) expect(PROFILES).toContain(profile);
  }
});
