// Which session of a line someone's action reaches (2026-12-27-82, P8 and P10).
import { expect, it } from "vitest";

import type { Line } from "../work-lines/lines.ts";
import { createLineActionsHost, type LineActionsHostDeps } from "./line-actions-host.ts";

it("guides the session that works, and not the short one beside it, which answered last", async () => {
  const line: Line = { id: "l-1", bot: "kiwi", origin: "item", source: "c-1", ref: "k", label: null, createdAt: 1 }, guided: string[] = [];
  const session = (thread: string, openedAt: number) => ({ thread, line: line.id, from: null, openedAt, endedAt: null, outcome: null, to: null });
  const act = createLineActionsHost({
    lines: { registry: () => ({ line: () => line }) }, places: { sessionsOf: () => [session("own", 1), session("beside", 2)] },
    access: { allows: () => "operator", reachLine: () => ({ ok: true }) }, answers: (thread: string) => thread === "beside",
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
    lines: { registry: () => ({ line: () => line }) }, places: { sessionsOf: () => [{ thread: "own", line: line.id, from: null, openedAt: 1, endedAt: null, outcome: null, to: null }] },
    access: { allows: () => "operator", reachLine: () => ({ ok: true }) }, answers: () => false, personName: () => "Ana", wrote: () => {}, drain: () => {}, inherit: () => {},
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
