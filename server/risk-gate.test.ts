import { describe, expect, it } from "vitest";

import { createRiskGate } from "./risk-gate.ts";

const gate = (over: Partial<Parameters<typeof createRiskGate>[0]> = {}) => createRiskGate({
  readOutside: () => true,
  generationOf: () => "g1",
  unattended: () => false,
  ...over,
});

describe("createRiskGate", () => {
  it("holds an action of a marked conversation whose turn has a person", () => {
    expect(gate().holds("bot", "t")).toBe(true);
  });

  it("changes nothing in a conversation that read nothing from outside", () => {
    expect(gate({ readOutside: () => false }).holds("bot", "t")).toBe(false);
  });

  it("leaves a turn nobody watches to the mandate, which never opens a card", () => {
    const asked: unknown[] = [];
    expect(gate({ unattended: (turn) => { asked.push(turn); return true; } }).holds("bot", "t")).toBe(false);
    expect(asked).toEqual([{ botId: "bot", threadId: "t", generation: "g1" }]);
  });

  it("holds when it cannot tell whether the conversation is marked or watched", () => {
    const fail = () => { throw new Error("no"); };
    expect(gate({ readOutside: fail }).holds("bot", "t")).toBe(true);
    expect(gate({ unattended: fail }).holds("bot", "t")).toBe(true);
  });

  it("holds outside a running turn: nothing says it is unattended", () => {
    expect(gate({ generationOf: () => undefined, unattended: () => true }).holds("bot", "t")).toBe(true);
  });
});
