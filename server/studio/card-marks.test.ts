import { afterEach, expect, it, vi } from "vitest";

import { enterCallTurn } from "./call-turn.ts";
import { cardMarks, noteCard, watchCards } from "./card-marks.ts";

let stop = () => {};
afterEach(() => { stop(); vi.restoreAllMocks(); });

type Turn = { person: string | null; began?: "own" | "passed" | "nobody" };
/** The turns running in the conversation, by generation; the card is made in the call of `g1` unless said. */
function setup(turns: Record<string, Turn> = { g1: { person: "p_ana" } }, call: string | null = "g1") {
  const add = vi.fn();
  stop = watchCards(cardMarks({ marks: { add }, turns: {
    beganBy: (_thread, generation) => turns[generation]?.began ?? (turns[generation]?.person ? "own" : "nobody"),
    turnActorOf: (_thread, generation) => turns[generation]?.person ?? null,
  } }));
  if (call !== null) enterCallTurn({ threadId: "t1", generation: call });
  return add;
}
const card = { threadId: "t1", requestId: "r1", botIds: ["a", "b", "a"], undoable: true };

it("marks every bot of the change once, undone by the card's own receipt", () => {
  const add = setup();
  noteCard(card);
  expect(add.mock.calls).toEqual([[{ person: "p_ana", nodes: ["bot:a", "bot:b"], undo: { threadId: "t1", requestId: "r1" }, request: "g1" }]]);
});

it("says which change of the history it was", () => {
  const add = setup();
  noteCard({ ...card, change: "c9" });
  expect(add.mock.calls[0]![0]).toMatchObject({ change: "c9" });
});

it("takes nodes that are not bots, and offers no undo where the card has none", () => {
  const add = setup();
  noteCard({ threadId: "t1", requestId: "r1", nodes: ["unit:u1"], undoable: false });
  expect(add.mock.calls).toEqual([[{ person: "p_ana", nodes: ["unit:u1"], undo: null, request: "g1" }]]);
});

it.each([
  ["nobody", { person: null }],
  ["an automation, also one whose item is not known", { person: "p_ana", began: "nobody" as const }],
])("marks nothing of a turn that is %s", (_what, turn) => {
  const add = setup({ g1: turn });
  noteCard(card);
  expect(add).not.toHaveBeenCalled();
});

it("tells who asked by the turn that made the card, with two members' turns running in the room", () => {
  const add = setup({ g1: { person: "p_ana" }, g2: { person: "p_rui" } }, "g1");
  noteCard(card);
  expect(add.mock.calls[0]![0]).toMatchObject({ person: "p_ana", request: "g1" });
});

it("marks nothing that no call of the conversation made", () => {
  const add = setup(undefined, null);
  noteCard({ ...card, threadId: "t2" });
  expect(add).not.toHaveBeenCalled();
});

it("marks nothing of a card of another conversation than the call's", () => {
  const add = setup();
  noteCard({ ...card, threadId: "t2" });
  expect(add).not.toHaveBeenCalled();
});

it("never fails the change it marks", () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  stop = watchCards(() => { throw new Error("boom"); });
  expect(() => noteCard(card)).not.toThrow();
});

it("marks nothing where nobody watches", () => {
  const add = setup();
  stop();
  noteCard(card);
  expect(add).not.toHaveBeenCalled();
});
