import { expect, it } from "vitest";
import { addForkOptimistic, reduceForkPanel, removeForkOptimistic, type ForkPanelState } from "./fork-panel";
import { initialState, reducer, type AppState, type Message } from "./store";

const source: Message = { id: "source", role: "user", kind: "text", text: "Start", at: 1, parentId: null };
const panel = (): ForkPanelState => ({
  kind: "bot", ownerId: "bot", threadId: "fork", messages: [source], activeLeafId: source.id,
  loading: false, loadId: "load-1", loadFailed: false,
});
const state = (forkPanel = panel()): AppState => ({
  forkPanel, bots: [{ id: "bot", threadId: "main" }], groups: [],
}) as unknown as AppState;

it("reconciles a send in the fork panel and keeps an off-leaf insertion off the visible path", () => {
  const sent = addForkOptimistic(state(), { type: "send", botId: "bot", threadId: "fork", text: "Continue", sendId: "send-1" });
  expect(sent.forkPanel?.messages.at(-1)?.id).toBe("optimistic-send-1");
  const confirmed: Message = { id: "confirmed", role: "user", kind: "text", text: "Continue", at: 2, parentId: source.id, sendId: "send-1" };
  const arrived = reduceForkPanel(sent, { type: "forkPanelMessage", threadId: "fork", message: confirmed });
  expect(arrived.forkPanel?.messages.map((message) => message.id)).toEqual(["source", "confirmed"]);
  expect(arrived.forkPanel?.activeLeafId).toBe("confirmed");
  const offLeaf: Message = { id: "artifact", role: "bot", kind: "text", text: "Late", at: 3, parentId: source.id };
  const late = reduceForkPanel(arrived, { type: "forkPanelMessage", threadId: "fork", message: offLeaf });
  expect(late.forkPanel?.activeLeafId).toBe("confirmed");
});

it("restores the fork leaf after a failed optimistic send", () => {
  const sent = addForkOptimistic(state(), { type: "send", botId: "bot", threadId: "fork", text: "Continue", sendId: "send-1" });
  const removed = removeForkOptimistic(sent, { type: "optimisticMessageRemoved", threadId: "fork", sendId: "send-1" });
  expect(removed.forkPanel?.messages).toEqual([source]);
  expect(removed.forkPanel?.activeLeafId).toBe(source.id);
});

it("removes a failed bot fork send before buffering background thread events", () => {
  const start = {
    ...initialState,
    bots: [{ id: "bot", threadId: "main", messages: [], tasks: [{ threadId: "fork" }] }],
    forkPanel: panel(),
  } as unknown as AppState;
  const sent = addForkOptimistic(start, { type: "send", botId: "bot", threadId: "fork", text: "Continue", sendId: "send-1" });
  const removed = reducer(sent, { type: "optimisticMessageRemoved", threadId: "fork", sendId: "send-1" });
  expect(removed.forkPanel?.messages).toEqual([source]);
  expect(removed.forkPanel?.activeLeafId).toBe(source.id);
});

it("switches to the selected branch in the panel while keeping the source thread selected", () => {
  const alternate: Message = { ...source, id: "alternate", at: 2 };
  const answer: Message = { ...source, id: "answer", role: "bot", at: 3, parentId: alternate.id };
  const start = {
    ...initialState,
    bots: [{ id: "bot", threadId: "main", activeLeafId: "main-leaf" }],
    forkPanel: { ...panel(), messages: [source, alternate, answer] },
  } as unknown as AppState;
  const switched = reducer(start, { type: "switchBranch", botId: "bot", threadId: "fork", messageId: alternate.id });
  expect(switched.forkPanel?.activeLeafId).toBe(answer.id);
  expect(switched.bots[0]?.activeLeafId).toBe("main-leaf");
});

it("ignores a stale load failure after retrying the same fork", () => {
  const retry = reduceForkPanel(state(), { type: "openForkPanel", kind: "bot", ownerId: "bot", threadId: "fork", loadId: "load-2" });
  expect(reduceForkPanel(retry, { type: "forkPanelLoadFailed", threadId: "fork", loadId: "load-1" })).toBe(retry);
  const failed = reduceForkPanel(retry, { type: "forkPanelLoadFailed", threadId: "fork", loadId: "load-2" });
  expect(failed.forkPanel).toMatchObject({ loading: false, loadFailed: true });
});

it("prefers a live patch over an older fetched copy while loading", () => {
  const loading = reduceForkPanel(state(), { type: "openForkPanel", kind: "bot", ownerId: "bot", threadId: "fork", loadId: "load-2" });
  const live: Message = { ...source, text: "Updated" };
  const updated = reduceForkPanel(loading, { type: "forkPanelMessage", threadId: "fork", message: live, patch: true });
  const loaded = reduceForkPanel(updated, { type: "forkPanelLoaded", threadId: "fork", loadId: "load-2", messages: [source], activeLeafId: source.id });
  expect(loaded.forkPanel).toMatchObject({ loading: false, activeLeafId: source.id });
  expect(loaded.forkPanel?.messages[0]?.text).toBe("Updated");
});

const reply = (id: string, at: number, parentId: string | null): Message => ({ id, role: "bot", kind: "text", text: id, at, parentId });
const resyncing = (forkPanel = panel()) => reduceForkPanel(state(forkPanel), { type: "forkPanelResync" });
const loaded = (from: AppState, messages: Message[], activeLeafId: string, olderPending = false) =>
  reduceForkPanel(from, { type: "forkPanelLoaded", threadId: "fork", loadId: "load-1", messages, activeLeafId, olderPending });

it("reads a thread again over the stale rows in one step, following the server's branch", () => {
  const start = resyncing();
  const edited = { ...source, text: "Edited while away" };
  const missed = reply("missed", 2, source.id);
  expect(loaded(start, [missed], missed.id, true)).toBe(start);
  const done = loaded(start, [edited, missed], missed.id);
  expect(done.forkPanel).toMatchObject({ messages: [edited, missed], activeLeafId: missed.id, loading: false });
  expect(done.forkPanel?.resync).toBeUndefined();
});

it("keeps what arrived or was sent after the second read began", () => {
  const sent = addForkOptimistic(resyncing(), { type: "send", botId: "bot", threadId: "fork", text: "Continue", sendId: "send-1" });
  const patched = reduceForkPanel(sent, { type: "forkPanelMessage", threadId: "fork", message: { ...source, text: "Newer" }, patch: true });
  const done = loaded(patched, [source], source.id);
  expect(done.forkPanel?.messages.map((message) => message.text)).toEqual(["Newer", "Continue"]);
  expect(done.forkPanel?.activeLeafId).toBe("optimistic-send-1");
});

it("keeps the earlier rows when the second read stops part way", () => {
  const tail = reply("tail", 2, source.id);
  const start = resyncing({ ...panel(), messages: [source, tail], activeLeafId: tail.id });
  const missed = reply("missed", 3, tail.id);
  expect(loaded(start, [tail, missed], missed.id).forkPanel?.messages).toEqual([source, tail, missed]);
});

it("keeps the shown rows when the second read fails", () => {
  const failed = reduceForkPanel(resyncing(), { type: "forkPanelLoadFailed", threadId: "fork", loadId: "load-1" });
  expect(failed.forkPanel).toMatchObject({ messages: [source], loadFailed: false });
});
