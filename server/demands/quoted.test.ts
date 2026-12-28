import { expect, it } from "vitest";

import { saysLiterally } from "./quoted.ts";

it("takes only words that stand in the message as they are", () => {
  const said = "Olá! Já  mandei\na planilha (v2) ontem.";
  for (const words of ["Já mandei a planilha", "já mandei", "(v2)", "ontem."]) expect([words, saysLiterally(said, words)]).toEqual([words, true]);
  for (const words of ["", "  ", "!", "mande", "andei", "mandei planilha", "v"]) expect([words, saysLiterally(said, words)]).toEqual([words, false]);
  expect(saysLiterally("tok, ok", "ok"), "a later whole word").toBe(true);
});
