import { describe, expect, it } from "vitest";

import { matches, plain } from "./trigger-words.ts";

describe("the words a trigger waits for", () => {
  it("are found whole, whatever the accents, the capitals and the spaces", () => {
    expect(matches(["gás"], "Cheiro de GAS aqui")).toBe(true);
    expect(matches(["GAS"], "cheiro de gás")).toBe(true);
    expect(matches(["vazamento  no\nteto"], "tem VAZAMENTO no   teto\nda sala")).toBe(true);
    expect(matches(["incêndio", "gás"], "acho que é gás")).toBe(true);
  });

  it("are not found inside another word, before or after", () => {
    for (const text of ["gasto", "biogas", "gas2", "o gasto do biogas"]) expect(matches(["gás"], text), text).toBe(false);
    expect(matches(["gás"], "o gasto de gás"), "a later one is whole").toBe(true);
    expect(matches(["no teto"], "vazamento no tetos")).toBe(false);
  });

  it("are found next to punctuation, an emoji or the ends of the text", () => {
    for (const text of ["gás", "gás!", "(gás)", "*gás*", "_gás_", "🔥gás🔥", "corre:gás,rápido", "\"gás\""]) expect(matches(["gás"], text), text).toBe(true);
  });

  it("may have signs of their own, which mean nothing but themselves", () => {
    expect(matches(["c++"], "erro no C++ de novo")).toBe(true);
    expect(matches(["a.c"], "abc")).toBe(false);
    expect(matches(["(urgente)"], "aviso (urgente) hoje")).toBe(true);
  });

  it("end where the letters of any writing end, also those outside the basic plane", () => {
    expect(matches(["غاز"], "رائحة غَاز هنا")).toBe(true);
    expect(matches(["غاز"], "الغاز")).toBe(false);
    expect(matches(["水漏れ"], "至急、水漏れ！")).toBe(true);
    expect(matches(["水漏れ"], "水漏れが")).toBe(false);
    expect(matches(["ab"], "𠮷ab")).toBe(false);
    expect(matches(["ab"], "ab𠮷")).toBe(false);
  });

  it("find nothing when there is none, or when one says nothing", () => {
    expect(matches([], "gás")).toBe(false);
    for (const empty of ["", "  ", "\u0301"]) expect(matches([empty], "gás, e mais"), JSON.stringify(empty)).toBe(false);
    expect(matches(["gás"], "")).toBe(false);
  });

  it("are compared as plain text", () => {
    expect(plain("  São\n JOÃO ")).toBe("sao joao");
  });
});
