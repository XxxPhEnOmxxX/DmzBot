import { describe, expect, it } from "vitest";

import { statedInConversation, type Candidate, type CaptureTurn } from "./memory-capture.ts";

const fact = (evidence: string) => ({ kind: "fact", text: evidence, aboutUser: true, evidence }) as Candidate;
const said = (person: string) => [{ person }] as unknown as CaptureTurn[];
const stated = (line: string, evidence: string) => statedInConversation(fact(evidence), said(line), true);

describe("a fact said only as a supposition", () => {
  it.each([
    "Suppose I live in Lisbon.",
    "What if I live in Lisbon.",
    "Suponha que eu moro em Lisboa.",
    "Suponhamos que eu moro em Lisboa.",
    "Supondo que eu moro em Lisboa.",
    "Imagine que eu moro em Lisboa.",
    "Imagina que eu moro em Lisboa.",
    "Vamos supor que eu moro em Lisboa.",
    "Digamos que eu moro em Lisboa.",
    "Faz de conta que eu moro em Lisboa.",
    "Faça de conta que eu moro em Lisboa.",
    "Finja que eu moro em Lisboa.",
    "Hipoteticamente, eu moro em Lisboa.",
    "Numa situação hipotética eu moro em Lisboa.",
    "E se eu moro em Lisboa.",
    "Mas e se eu moro em Lisboa.",
    "E SE eu moro em Lisboa.",
  ])("is not taken: %s", (line) => {
    expect(stated(line, "eu moro em Lisboa") || stated(line, "I live in Lisbon")).toBe(false);
  });

  it.each([
    "Eu moro em Lisboa.",
    "Trabalho com isso e se precisar eu moro em Lisboa.",
    "Imagina, eu moro em Lisboa.",
  ])("a plain statement is taken: %s", (line) => {
    expect(stated(line, "eu moro em Lisboa")).toBe(true);
  });
});
