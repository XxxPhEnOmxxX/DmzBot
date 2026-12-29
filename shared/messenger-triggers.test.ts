import { describe, expect, it } from "vitest";

import { triggerInputSchema } from "./messenger-triggers.ts";

const word = { kind: "word", name: "Leaks", groups: ["g"], words: ["leak"], instructions: "Open a ticket." };
const takes = (input: unknown) => triggerInputSchema.safeParse(input).success;

describe("what a trigger is made of", () => {
  it("starts with three from a person and twenty from a group each ten minutes", () => {
    expect(triggerInputSchema.parse(word)).toEqual({ ...word, perPerson: 3, perGroup: 20 });
    expect(triggerInputSchema.parse({ kind: "newcomer", name: " Hello ", groups: ["g"], instructions: "Say who came." })).toEqual({ kind: "newcomer", name: "Hello", groups: ["g"], instructions: "Say who came.", perPerson: 3, perGroup: 20 });
  });

  it.each([
    ["a name of 60", { name: "n".repeat(60) }, true], ["a name of 61", { name: "n".repeat(61) }, false], ["no name", { name: "  " }, false],
    ["20 words", { words: Array.from({ length: 20 }, (_, at) => `word ${at}`) }, true], ["21 words", { words: Array.from({ length: 21 }, (_, at) => `word ${at}`) }, false], ["no word", { words: [] }, false],
    ["a word of 2", { words: ["ok"] }, true], ["a word of 1", { words: ["a "] }, false], ["a word of 60", { words: ["w".repeat(60)] }, true], ["a word of 61", { words: ["w".repeat(61)] }, false],
    ["a word with no letter", { words: ["?!"] }, false], ["a word said twice", { words: ["Gás", "gas"] }, false],
    ["no group", { groups: [] }, false], ["a group twice", { groups: ["g", "g"] }, false],
    ["instructions of 4000", { instructions: "i".repeat(4_000) }, true], ["of 4001", { instructions: "i".repeat(4_001) }, false], ["none", { instructions: " " }, false],
    ["20 from a person", { perPerson: 20 }, true], ["21 from a person", { perPerson: 21 }, false], ["none from a person", { perPerson: 0 }, false], ["half of one", { perPerson: 1.5 }, false],
    ["100 from a group", { perGroup: 100 }, true], ["101 from a group", { perGroup: 101 }, false], ["none from a group", { perGroup: 0 }, false],
    ["something nobody knows", { always: true }, false],
  ])("of a word: %s", (_name, more, expected) => {
    expect(takes({ ...word, ...more })).toBe(expected);
  });

  it("is of its kind alone: no words for who comes in, and no group for a channel that falls", () => {
    const down = { kind: "down", name: "Fell", instructions: "Tell the team." };
    expect(takes(down)).toBe(true);
    for (const more of [{ groups: ["g"] }, { words: ["leak"] }, { perPerson: 3 }]) expect(takes({ ...down, ...more }), JSON.stringify(more)).toBe(false);
    expect(takes({ ...word, kind: "newcomer" })).toBe(false);
    expect(takes({ ...word, kind: "always" })).toBe(false);
  });
});
