// Which session of a line someone's action reaches (2026-12-27-82, P8 and P10).
import { expect, it } from "vitest";

import { createLineHolds } from "../work-lines/hold.ts";
import type { Line } from "../work-lines/lines.ts";
import { testLines } from "../work-lines/testing/test-lines.ts";
import { createLineActionsHost, type LineActionsHostDeps } from "./line-actions-host.ts";

it("guides the session that works, and not the short one beside it, which answered last", async () => {
  const line: Line = { id: "l-1", bot: "kiwi", origin: "item", source: "c-1", ref: "k", label: null, createdAt: 1 }, guided: string[] = [];
  const session = (thread: string, openedAt: number) => ({ thread, line: line.id, from: null, openedAt, endedAt: null, outcome: null, to: null });
  const act = createLineActionsHost({
    lines: { registry: () => ({ line: () => line, recordLine: () => {} }) }, places: { sessionsOf: () => [session("own", 1), session("beside", 2)] },
    access: { allows: () => "operator", reachLine: () => ({ ok: true }), opens: () => true }, answers: (thread: string) => thread === "beside",
    held: { holds: { held: () => "taken", takenBy: () => null } }, personName: () => "Ana", wrote: () => {},
    store: { bot: () => ({ id: "kiwi", name: "Kiwi", tasks: [{ threadId: "own", updatedAt: 1 }, { threadId: "beside", updatedAt: 2 }] }), appendMessage: (thread: string) => { guided.push(thread); } },
  } as unknown as LineActionsHostDeps);
  expect(await act({ person: "p-1" }, line.id, "guide", "Check the seal first")).toEqual({ ok: true, changed: true });
  expect(guided).toEqual(["own"]);
});

it("sends outside what whoever took the line writes on the web, and nobody else's words", async () => {
  const line: Line = { id: "l-1", bot: "kiwi", origin: "contact", source: "c-1", ref: "k", label: null, createdAt: 1 }, sent: unknown[][] = [];
  let held: "taken" | null = "taken";
  const act = createLineActionsHost({
    lines: { registry: () => ({ line: () => line, recordLine: () => {} }) }, places: { sessionsOf: () => [{ thread: "own", line: line.id, from: null, openedAt: 1, endedAt: null, outcome: null, to: null }] },
    access: { allows: () => "operator", reachLine: () => ({ ok: true }), opens: () => true }, answers: () => false, personName: () => "Ana", wrote: () => {}, drain: () => {}, inherit: () => {},
    held: { holds: { held: () => held, takenBy: () => (held ? { person: "p-1", at: 1 } : null) } }, outside: (...what: unknown[]) => { sent.push(what); },
    store: { bot: () => ({ id: "kiwi", name: "Kiwi", tasks: [{ threadId: "own", updatedAt: 1 }] }), appendMessage: (_thread: string, row: object) => ({ id: "m-1", ...row }) },
  } as unknown as LineActionsHostDeps);
  await act({ person: "p-1" }, line.id, "guide", "It leaves on Monday");
  expect(sent).toEqual([["kiwi", "own", expect.objectContaining({ id: "m-1", text: "It leaves on Monday", sender: { name: "Ana", id: "p-1" } })]]);
  await act({ person: "p-2" }, line.id, "guide", "Another operator");
  await act({ bot: "desk", thread: "t-9" }, line.id, "guide", "A bot");
  // Words a model wrote for the person are not theirs to be signed.
  await act({ person: "p-1", thread: "t-9" }, line.id, "guide", "Through a bot");
  held = null;
  await act({ person: "p-1" }, line.id, "guide", "To the bot");
  expect(sent).toHaveLength(1);
});

it("keeps what was done to a line and by whom, once, and lets the act stand when that cannot be written", async () => {
  const lines = testLines(), registry = lines.registry()!, holds = createLineHolds({ registry: () => registry, lineOf: () => null, roomHeld: () => false, anyRoomHeld: () => false, operates: () => true, released: () => {} });
  const { id } = registry.startSession({ bot: "kiwi", origin: "item", source: "c-1", ref: null }, "own");
  const person = registry.startSession({ bot: "kiwi", origin: "person", source: "", ref: "p-2" }, "chat").id, busy = new Set<string>();
  const act = createLineActionsHost({
    lines, places: { sessionsOf: (line: Line) => registry.sessionsOf(line.id) }, access: { allows: () => "operator", reachLine: () => ({ ok: true }), opens: () => true }, answers: () => false,
    held: { holds, released: () => {} }, personName: () => "Ana", wrote: () => {}, drain: () => {}, threadBusy: (_bot: string, thread: string) => busy.has(thread), stopThread: async () => {}, takeOver: async () => {}, handedOn: () => [], endSession: () => {},
    store: { bot: () => ({ id: "kiwi", name: "Kiwi", tasks: [] }), groupByThread: () => null, appendMessage: () => {} },
  } as unknown as LineActionsHostDeps);
  for (const action of ["pause", "pause", "resume", "take", "guide", "return", "cancel"] as const) expect((await act({ person: "p-1" }, id, action, "Tangerina")).ok, action).toBe(true);
  busy.add("chat");
  await act({ bot: "helper", thread: "t-link" }, person, "cancel");
  await act({ thread: "chat" }, person, "resume");
  const kept = () => registry.eventsOf("kiwi").filter(({ kind }) => kind !== "opened").map(({ kind, actor, thread }) => [kind, actor, thread]);
  const all = [["paused", "person:p-1", null], ["resumed", "person:p-1", null], ["taken", "person:p-1", null], ["guided", "person:p-1", "own"], ["returned", "person:p-1", null], ["cancelled", "person:p-1", "own"], ["cancelled", "bot:helper", "chat"]];
  expect(kept()).toEqual(all);
  registry.recordLine = () => { throw new Error("full"); };
  expect(await act({ person: "p-1" }, person, "pause")).toEqual({ ok: true, changed: true });
  expect([holds.held(person), kept()]).toEqual(["paused", all]);
});
