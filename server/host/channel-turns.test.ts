// Which turns of a conversation are a channel's run's own, when a person and the run both hand work on in it.
import { expect, it } from "vitest";

import { createChannelTurns } from "./channel-turns.ts";

/** One conversation, where each hand-off keeps the turn its chain began in, as the coordinator records it. */
function conversation() {
  const roots = new Map<string, string>(), turns = createChannelTurns({ rootOf: (work) => roots.get(work) });
  let request = new Set<string>();
  return {
    runOf: (generation: string) => turns.runOf(generation)?.run,
    resumed: (generation: string) => turns.runOf(generation)?.resumed,
    /** A turn of its own request: a run's, or a person's message. */
    begins(generation: string, run?: string) { request = new Set([generation]); turns.started(generation, run === undefined ? {} : { automationRunId: run }, request); },
    /** What a colleague was given in `from` came back. While a run is open, the server names it on every continuation. */
    comesBack(generation: string, from: string, sameRequest = false) {
      roots.set(`work-of-${from}`, from);
      request = sameRequest ? new Set([...request, generation]) : new Set([generation]);
      turns.started(generation, { cardContinuation: true, automationRunId: "R", coordination: { id: `work-of-${from}` } }, request);
    },
    /** A card its turn `from` left open was answered: the server goes on with that turn's own work, which no run is open for. */
    cardAnswered(generation: string, from: string, sameRequest = true) {
      roots.set(from, from);
      request = sameRequest ? new Set([...request, generation]) : new Set([generation]);
      turns.started(generation, { cardContinuation: true, coordination: { id: from } }, request);
    },
    /** The latest request goes on for another reason: a retry, or a check of its work. */
    goesOn(generation: string) { request = new Set([...request, generation]); turns.started(generation, { cardContinuation: true, automationRunId: "R" }, request); },
    /** Woken by something that names no request: a check-back, a goal's step. */
    wakes(generation: string) { request = new Set([generation]); turns.started(generation, { cardContinuation: true, automationRunId: "R" }, request); },
  };
}

it("are the run's first turn, and its return from a colleague", () => {
  const one = conversation();
  one.begins("g1", "R");
  one.comesBack("g2", "g1", true);
  expect([one.runOf("g1"), one.runOf("g2")]).toEqual(["R", "R"]);
});

it("are the run's return from a colleague also after a person wrote there", () => {
  const one = conversation();
  one.begins("g1", "R");
  one.begins("p1");
  one.comesBack("g2", "g1");
  expect(one.runOf("p1")).toBeUndefined();
  expect(one.runOf("g2")).toBe("R");
  one.comesBack("g3", "g2");
  expect(one.runOf("g3"), "handed on again by that return").toBe("R");
});

it("are not a person's work coming back, though the run is open and spoke last", () => {
  const one = conversation();
  one.begins("p1");
  one.begins("g1", "R");
  one.comesBack("p2", "p1");
  expect(one.runOf("p2")).toBeUndefined();
  one.goesOn("p3");
  expect(one.runOf("p3")).toBeUndefined();
});

it("are what goes on with a request of the run's, never with a person's or with none", () => {
  const one = conversation();
  one.begins("g1", "R");
  one.goesOn("g2");
  one.begins("p1");
  one.goesOn("p2");
  one.wakes("w1");
  expect(["g2", "p2", "w1"].map(one.runOf)).toEqual(["R", undefined, undefined]);
});

it("are not known for work whose beginning is not, as after a restart", () => {
  const one = conversation();
  one.comesBack("g2", "g1");
  expect(one.runOf("g2")).toBeUndefined();
});

it("tell what a card of the run's own turn, once answered, resumed from what goes on by itself", () => {
  const one = conversation();
  one.begins("g1", "R");
  one.goesOn("g2");
  one.cardAnswered("g3", "g1");
  expect(["g1", "g2", "g3"].map(one.runOf)).toEqual(["R", "R", "R"]);
  expect(["g1", "g2", "g3"].map(one.resumed)).toEqual([false, false, true]);
});

it("are not a person's card, nor their message, after the run's turn", () => {
  const one = conversation();
  one.begins("p1");
  one.begins("g1", "R");
  one.cardAnswered("p2", "p1", false);
  one.begins("p3");
  expect(["p2", "p3"].map(one.runOf)).toEqual([undefined, undefined]);
});
