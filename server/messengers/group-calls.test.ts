import { describe, expect, it } from "vitest";

import { answererOf, callsOf, createEndless, type GroupCall } from "./group-calls.ts";

const NAMES: Record<string, string> = { sales: "Vendas", support: "Suporte", plus: "Vendas Plus", twin: "Vendas", accent: "Órion", none: "" };
const nameOf = (bot: string) => NAMES[bot] ?? null;
const answers = (text: string | undefined, bots: string[], answered: string | null = null) => answererOf({ text, answered }, bots, nameOf);

describe("which bot of a group answers", () => {
  it("is the one it was given to, unless the message starts with the name of another let into it", () => {
    expect(answers("@dmz what is the price?", ["sales", "support"])).toBe("sales");
    expect(answers("@dmz Suporte, it is broken", ["sales", "support"])).toBe("support");
    expect(answers("/ask@dmz_bot suporte: it is broken", ["sales", "support"])).toBe("support");
    expect(answers("Suporte @dmz it is broken", ["sales", "support"])).toBe("support");
    expect(answers("@dmz órion help", ["sales", "accent"])).toBe("accent");
    expect(answers("@dmz orion help", ["sales", "accent"])).toBe("accent");
  });

  it("is not changed by a name further on, by part of a word, nor by a bot that was not let in", () => {
    expect(answers("@dmz tell Suporte it is broken", ["sales", "support"])).toBe("sales");
    expect(answers("@dmz suportes are down", ["sales", "support"])).toBe("sales");
    expect(answers("@dmz Suporte, it is broken", ["sales"])).toBe("sales");
    expect(answers("@dmz hello", ["sales", "none"])).toBe("sales");
  });

  it("takes the longest name, and the first bot of two called the same", () => {
    expect(answers("@dmz Vendas Plus, the price?", ["support", "sales", "plus"])).toBe("plus");
    expect(answers("@dmz Vendas, the price?", ["support", "twin", "sales"])).toBe("twin");
  });

  it("is the one whose message is answered, while it is let in and nobody else is named", () => {
    expect(answers("and tomorrow?", ["sales", "support"], "support")).toBe("support");
    expect(answers(undefined, ["sales", "support"], "support")).toBe("support");
    expect(answers("Vendas, and tomorrow?", ["sales", "support"], "support")).toBe("sales");
    expect(answers("and tomorrow?", ["sales"], "support")).toBe("sales");
  });

  it("is nobody when no bot was let in", () => {
    expect(answers("@dmz hello", [])).toBeNull();
    expect(answers("@dmz hello", [], "sales")).toBeNull();
  });
});

describe("the calls that waited", () => {
  const call = (key: string, bot: string, person: string | null): GroupCall => ({ key, bot, person });
  const shape = (calls: GroupCall[]) => callsOf(calls).map(({ bot, reach, messages }) => [bot, reach, messages.map(({ key }) => key).join("")]);

  it("make one turn for each reach, in the order each first called", () => {
    expect(shape([call("a", "sales", null), call("b", "sales", "ana"), call("c", "sales", null), call("d", "sales", "bo"), call("e", "sales", "ana")])).toEqual([
      ["sales", { outsider: true }, "ac"], ["sales", { person: "ana" }, "be"], ["sales", { person: "bo" }, "d"],
    ]);
  });

  it("never join those of two bots", () => {
    expect(shape([call("a", "sales", "ana"), call("b", "support", "ana")])).toEqual([["sales", { person: "ana" }, "a"], ["support", { person: "ana" }, "b"]]);
  });

  it("do not take a person for someone from outside, whatever their id", () => {
    expect(shape([call("a", "sales", ""), call("b", "sales", null), call("c", "sales", "outsider")])).toHaveLength(3);
  });

  it("are none when nobody called", () => expect(callsOf([])).toEqual([]));
});

describe("a conversation without end", () => {
  const MINUTE = 60_000;
  function fixture() {
    let at = 1_000_000;
    const endless = createEndless(() => at);
    return { endless, pass: (ms: number) => { at += ms; }, answer: (times: number, group = "g", member = "robot") => Array.from({ length: times }, () => endless.answered(group, member)) };
  }

  it("stops after ten answers in a row to the same member, is told once, and may go on an hour later", () => {
    const { endless, pass, answer } = fixture();
    expect(answer(9)).toEqual(Array(9).fill(false));
    expect(endless.rests("g", "robot")).toBe(false);
    expect(answer(1), "the tenth is the one that is told").toEqual([true]);
    expect(endless.rests("g", "robot")).toBe(true);
    expect(answer(12), "those already on their way are not told again").toEqual(Array(12).fill(false));
    pass(60 * MINUTE - 1);
    expect(endless.rests("g", "robot")).toBe(true);
    pass(1);
    expect(endless.rests("g", "robot")).toBe(false);
    expect(answer(9), "it counts from nothing again").toEqual(Array(9).fill(false));
  });

  it("does not stop who talks slowly", () => {
    const { endless, pass } = fixture();
    for (let one = 0; one < 40; one += 1) { expect(endless.answered("g", "ana")).toBe(false); pass(MINUTE + 7_000); }
  });

  it("starts over when someone else speaks, and not when the same member does", () => {
    const { endless, answer } = fixture();
    answer(9);
    endless.spoke("g", "robot");
    expect(answer(1)).toEqual([true]);
    answer(9, "h");
    endless.spoke("h", "ana");
    expect(answer(9, "h")).toEqual(Array(9).fill(false));
  });

  it("rests for that member of that group alone, also while others speak", () => {
    const { endless, answer } = fixture();
    answer(10);
    endless.spoke("g", "ana");
    expect(endless.rests("g", "robot")).toBe(true);
    expect(endless.rests("g", "ana")).toBe(false);
    expect(endless.rests("h", "robot")).toBe(false);
  });
});
