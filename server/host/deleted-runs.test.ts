import { expect, it, vi } from "vitest";

import { createDeletedRuns, type DeletedRunsDeps } from "./deleted-runs.ts";

function fixture(over: Partial<DeletedRunsDeps["coordinator"]> = {}, asks = (): void => {}) {
  const order: string[] = [], said: [string, string][] = [];
  const store = {
    threadsGoing: (ids: readonly string[]) => { order.push(`leftovers ${ids.join()}`); }, groupByThread: () => null, botByThread: (id: string) => (id === "work" ? { id: "builder" } : null),
    appendMessage: (id: string, message: { tool: { name: string } }) => { said.push([id, message.tool.name]); },
  };
  const deps = {
    store, language: () => "en", bursts: { forgetThreads: () => { order.push("bursts"); } }, connectionRequests: { forgetThreads: (ids: readonly string[]) => { asks(); order.push(`asks ${ids.join()}`); } },
    routines: { forgetTriggerFailures: (ids: readonly string[]) => { order.push(`failures ${ids.join()}`); } },
    coordinator: { stopWaitedFor: () => [{ botId: "builder", threadId: "work" }], forgetThreads: () => { order.push("runs"); return [{ botId: "builder", threadId: "work" }, { botId: "x", threadId: "gone too" }]; }, ...over },
  } as unknown as DeletedRunsDeps;
  return { store, order, said, runs: createDeletedRuns(deps) };
}
const NOTICE = "notice: Stopped: the conversation this request came from was deleted.";

it("takes the record of what ran before anything else, and says it where work was stopped", () => {
  const { store, order, said } = fixture();
  store.threadsGoing(["one", "two"]);
  expect([order, said]).toEqual([["asks one,two", "runs", "bursts", "failures one,two", "leftovers one,two"], [["work", NOTICE]]]);
});

it("lets nothing be deleted when that record cannot go", () => {
  const { store, order, said } = fixture({ forgetThreads: vi.fn(() => { throw new Error("disk"); }) });
  expect(() => { store.threadsGoing(["one"]); }).toThrow("disk");
  // The reason alone is gone: the conversation is still there, and deleting it again finishes.
  expect([order, said]).toEqual([["asks one"], []]);
});

it("lets nothing be deleted, nor any work stopped, when what a bot asked for there cannot go", () => {
  const { store, order, said } = fixture({}, () => { throw new Error("disk"); });
  expect(() => { store.threadsGoing(["one"]); }).toThrow("disk");
  expect([order, said]).toEqual([[], []]);
});

it("says it when the bot that asked is about to go", () => {
  const { runs, said, order } = fixture();
  runs.stopping(["one"]);
  expect([said, order]).toEqual([[["work", NOTICE]], []]);
});
