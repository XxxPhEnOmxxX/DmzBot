// What the history of a memory layer shows and refuses, past the doors the server puts in front of it (2026-12-17-13).
import { describe, expect, it } from "vitest";

import { flushMemoryJournal, journalMemoryWrite } from "../memory-journal.ts";
import type { RequestAuth } from "../request-auth.ts";
import { ensureWorkspace } from "../workspace.ts";
import { createMemoryHistoryRoutes, type MemoryHistoryDeps } from "./memory-history.ts";

const LAYER = "history--room-g1";

function routes(over: Partial<MemoryHistoryDeps> = {}) {
  let tidied = 0;
  const handler = createMemoryHistoryRoutes({
    ownLayer: () => null,
    roomLayer: () => LAYER,
    ofRoom: (_group, threadId) => threadId === "room-thread",
    upkeepOn: () => true,
    upkeep: { tidy: async () => { tidied += 1; return { at: 1, expired: 0, duplicates: 0, superseded: 0, deferred: 0, contradictionsChecked: false }; }, status: () => ({ modelSteps: false }) },
    assertWithinLimit: () => {},
    threadTitle: () => undefined,
    ...over,
  });
  const call = async (method: string, path: string) => {
    let answer: { status: number; body: any } | undefined;
    await handler({ method, path, url: new URL(path, "http://x"), auth: {} as RequestAuth, req: {} as never, res: {} as never,
      json: (_res: unknown, status: number, body: unknown) => { answer = { status, body }; }, readBody: async () => ({}) } as never);
    return answer!;
  };
  return { call, tidied: () => tidied };
}

describe("a room's memory history", () => {
  it("leaves out a row from any conversation that is not the room's, and will not undo it", async () => {
    ensureWorkspace(LAYER);
    journalMemoryWrite(LAYER, "MEMORY.md", "- from the room\n", { actor: "bot", via: "turn", threadId: "room-thread" });
    journalMemoryWrite(LAYER, "MEMORY.md", "- from the room\n- from a private talk\n", { actor: "bot", via: "turn", threadId: "private-thread" });
    await flushMemoryJournal(LAYER);
    const { call } = routes();
    const shown = (await call("GET", "/api/groups/g1/memory/history/journal")).body.entries as { threadId?: string }[];
    expect(shown.map((entry) => entry.threadId)).toEqual(["room-thread"]);
    const hidden = (await routes({ ofRoom: () => true }).call("GET", "/api/groups/g1/memory/history/journal")).body.entries[0].id;
    expect((await call("POST", `/api/groups/g1/memory/history/journal/${hidden}/revert`)).status).toBe(404);
  });

  it("says why a tidy-up is refused at the spend limit, and runs nothing", async () => {
    const limit = Object.assign(new Error("The monthly limit was reached."), { code: "spend_cap", errorKey: "serverError.spend.limitReached", errorParams: { limit: "$1" } });
    const { call, tidied } = routes({ assertWithinLimit: () => { throw limit; } });
    expect(await call("POST", "/api/groups/g1/memory/history/tidy")).toEqual({ status: 409, body: { error: limit.message, code: "spend_cap", errorKey: limit.errorKey, errorParams: limit.errorParams } });
    expect(tidied()).toBe(0);
  });
});
