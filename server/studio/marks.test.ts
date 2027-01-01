import { afterEach, expect, it, vi } from "vitest";

import { inCallTurn } from "./call-turn.ts";
import { createStudioMarks, MARK_TTL_MS, markingApply } from "./marks.ts";

afterEach(() => { vi.restoreAllMocks(); });

function setup(tell = vi.fn<(person: string, id: string) => void>()) {
  let at = 1_000;
  const marks = createStudioMarks({ tell, now: () => at });
  return { marks, tell, later: (ms: number) => { at += ms; } };
}
const mine = { person: "p_ana", nodes: ["bot:a"], undo: { change: "c1" } };
const applyOf = (done: object) => ({ apply: vi.fn(async () => done) });
const changes = { find: () => ({ operations: [{ op: "pause", node: "bot:a", paused: true }, { op: "pause", node: "bot:a", paused: true }] }) } as never;
const viewer = { person: "p_ana" } as never;

it("keeps a mark for who asked alone, and tells them its id and nothing else", () => {
  const { marks, tell } = setup();
  marks.add(mine);
  const [person, id] = tell.mock.calls[0]!;
  expect(person).toBe("p_ana");
  expect(marks.get("p_ana", id)).toEqual({ id, nodes: ["bot:a"], undo: { change: "c1" } });
  expect(marks.get("p_rui", id)).toBeNull();
  expect(marks.get("p_ana", "nowhere")).toBeNull();
});

it("is gone after ten minutes", () => {
  const { marks, tell, later } = setup();
  marks.add(mine);
  const id = tell.mock.calls[0]![1];
  later(MARK_TTL_MS - 1);
  expect(marks.get("p_ana", id)).not.toBeNull();
  later(1);
  expect(marks.get("p_ana", id)).toBeNull();
  expect(MARK_TTL_MS).toBe(600_000);
});

it("marks nothing that touched no node", () => {
  const { marks, tell } = setup();
  marks.add({ ...mine, nodes: [] });
  expect(tell).not.toHaveBeenCalled();
});

it("marks what a bot did, each node once, and nothing done on the screen or already so", async () => {
  const { marks, tell } = setup(), add = vi.spyOn(marks, "add");
  const done = { change: "c1", undoable: true };
  for (const [result, via] of [[done, "screen"], [done, undefined], [{ change: null, undoable: false }, "bot"]] as const) {
    await markingApply(applyOf(result) as never, changes, marks).apply(viewer, [], undefined, via ? { via } : undefined);
  }
  expect(add).not.toHaveBeenCalled();
  expect(await markingApply(applyOf(done) as never, changes, marks).apply(viewer, [], undefined, { via: "bot" })).toBe(done);
  expect(add.mock.calls).toEqual([[{ person: "p_ana", nodes: ["bot:a"], undo: { change: "c1" }, change: "c1" }]]);
  expect(tell).toHaveBeenCalledTimes(1);
  add.mockClear();
  await markingApply(applyOf({ change: "c1", undoable: false }) as never, changes, marks).apply(viewer, [], undefined, { via: "bot" });
  // What says it in words is kept even where nothing takes it back.
  expect(add.mock.calls[0]![0]).toMatchObject({ undo: null, change: "c1" });
});

it("keeps the change done when the screen cannot be told", async () => {
  const logged = vi.spyOn(console, "error").mockImplementation(() => {});
  const { marks } = setup(vi.fn(() => { throw new Error("no stream"); })), done = { change: "c1", undoable: true };
  await expect(markingApply(applyOf(done) as never, changes, marks).apply(viewer, [], undefined, { via: "bot" })).resolves.toBe(done);
  expect(logged).toHaveBeenCalled();
});

it("is undone by the receipt once the conversation has one for the change", () => {
  const { marks, tell } = setup();
  marks.add(mine);
  marks.add({ person: "p_ana", nodes: ["bot:b"], undo: null });
  marks.carded({ change: "c1", threadId: "t", requestId: "r" });
  marks.carded({ change: "other", threadId: "t", requestId: "r2" });
  const [first, second] = tell.mock.calls.map(([, id]) => marks.get("p_ana", id)!.undo);
  expect([first, second]).toEqual([{ change: "c1", threadId: "t", requestId: "r" }, null]);
});

it("takes the turn of the call that made the change, which is how the marks of one request are told", async () => {
  const { marks, tell } = setup(), made = { change: "c1", undoable: false };
  await inCallTurn({ threadId: "t1", generation: "g1" }, () => markingApply(applyOf(made) as never, changes, marks).apply(viewer, [], undefined, { via: "bot" }));
  expect(marks.get("p_ana", tell.mock.calls[0]![1])).toMatchObject({ request: "g1", change: "c1", undo: null });
});

it("names again the newest notice of a person, while it lasts and was not undone", () => {
  const { marks, tell, later } = setup();
  expect(marks.missed("p_ana", () => false)).toBeNull();
  marks.add(mine);
  marks.add({ ...mine, nodes: ["bot:b"] });
  const newest = tell.mock.calls[1]![1];
  expect(marks.missed("p_ana", () => false)).toBe(newest);
  expect(marks.missed("p_rui", () => false)).toBeNull();
  expect(marks.missed("p_ana", ({ nodes }) => nodes.includes("bot:b"))).toBeNull();
  later(MARK_TTL_MS);
  expect(marks.missed("p_ana", () => false)).toBeNull();
});
