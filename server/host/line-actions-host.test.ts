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
    held: { holds: { held: () => "taken" } }, personName: () => "Ana", wrote: () => {},
    store: { bot: () => ({ id: "kiwi", name: "Kiwi", tasks: [{ threadId: "own", updatedAt: 1 }, { threadId: "beside", updatedAt: 2 }] }), appendMessage: (thread: string) => { guided.push(thread); } },
  } as unknown as LineActionsHostDeps);
  expect(await act({ person: "p-1" }, line.id, "guide", "Check the seal first")).toEqual({ ok: true, changed: true });
  expect(guided).toEqual(["own"]);
});
