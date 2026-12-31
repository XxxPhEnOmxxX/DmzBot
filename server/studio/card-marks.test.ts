import { afterEach, expect, it, vi } from "vitest";

import { cardMarks, noteCard, watchCards } from "./card-marks.ts";

let stop = () => {};
afterEach(() => { stop(); vi.restoreAllMocks(); });

function setup(turn: { person: string | null; automation?: string; woken?: true } | null = { person: "p_ana" }) {
  const add = vi.fn();
  stop = watchCards(cardMarks({ marks: { add }, latestTurn: () => turn }));
  return add;
}
const card = { threadId: "t1", requestId: "r1", botIds: ["a", "b", "a"], undoable: true };

it("marks every bot of the change once, undone by the card's own receipt", () => {
  const add = setup();
  noteCard(card);
  expect(add.mock.calls).toEqual([[{ person: "p_ana", nodes: ["bot:a", "bot:b"], undo: { threadId: "t1", requestId: "r1" } }]]);
});

it("takes nodes that are not bots, and offers no undo where the card has none", () => {
  const add = setup();
  noteCard({ threadId: "t1", requestId: "r1", nodes: ["unit:u1"], undoable: false });
  expect(add.mock.calls).toEqual([[{ person: "p_ana", nodes: ["unit:u1"], undo: null }]]);
});

it.each([
  ["nobody", { person: null }],
  ["an automation", { person: "p_ana", automation: "routine-1" }],
  ["a demand", { person: "p_ana", woken: true as const }],
  ["a turn that is not known", null],
])("marks nothing of what %s asked", (_name, turn) => {
  const add = setup(turn);
  noteCard(card);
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
