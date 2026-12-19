import { describe, expect, it } from "vitest";

import { OUTSIDE, OUTSIDE_EVENT, requestWorkOrigin, type WorkOrigin } from "../peer-provenance.ts";
import type { RoutineRun } from "../routines.ts";
import { createOutsideLineage, outsideEvent } from "./outside-lineage.ts";

function world() {
  const runs = new Map<string, RoutineRun>();
  const requests = new Map<string, WorkOrigin>();
  const lineage = createOutsideLineage({ activeRun: (threadId) => runs.get(threadId) ?? null, requestOrigin: (threadId) => requests.get(threadId) });
  return { lineage, runs, requests };
}
const webhookRun = (threadId: string, more: Partial<RoutineRun> = {}) => ({ id: "run-1", routineId: "hook", routineName: "Inbox", botId: "bot", threadId, status: "running", triggerSource: "webhook", ...more }) as RoutineRun;

describe("which turns an outside event drives", () => {
  it("counts a webhook's run and a request that came in from outside, and nothing else", () => {
    const w = world();
    expect(w.lineage.eventTurn("chat")).toBe(false);
    w.runs.set("hook-run", webhookRun("hook-run"));
    expect(w.lineage.eventRun("hook-run")).toBe(true);
    expect(w.lineage.eventTurn("hook-run")).toBe(true);
    w.requests.set("asked", OUTSIDE_EVENT);
    expect(w.lineage.eventTurn("asked")).toBe(true);
    w.requests.set("person", { kind: "user", request: "hi" });
    expect(w.lineage.eventTurn("person")).toBe(false);
  });
});

describe("the follow-up of a wait a person's own turn set", () => {
  const waitRun = (threadId: string, waitSetBy?: "owner" | "person") => webhookRun(threadId, { eventSource: "wait", ...(waitSetBy ? { waitSetBy } : {}) });

  it("is that person's work, not an outside event's", () => {
    for (const setBy of ["owner", "person"] as const) {
      const w = world();
      w.runs.set("hook-run", waitRun("hook-run", setBy));
      expect(outsideEvent(waitRun("hook-run", setBy))).toBe(false);
      expect(w.lineage.eventTurn("hook-run")).toBe(false);
    }
  });

  it("stays outside when nothing says who set the wait, as every wait from before did", () => {
    const w = world();
    w.runs.set("hook-run", waitRun("hook-run"));
    expect(outsideEvent(waitRun("hook-run"))).toBe(true);
    expect(w.lineage.eventTurn("hook-run")).toBe(true);
  });

  it("gives a webhook's or a connected app's run nothing, whatever it carries", () => {
    expect(outsideEvent(webhookRun("hook-run"))).toBe(true);
    expect(outsideEvent(webhookRun("hook-run", { waitSetBy: "owner" }))).toBe(true);
    expect(outsideEvent(webhookRun("hook-run", { eventSource: "app", waitSetBy: "owner" }))).toBe(true);
    expect(outsideEvent({ triggerSource: "schedule" })).toBe(false);
    const w = world();
    w.runs.set("hook-run", webhookRun("hook-run", { eventSource: "app", waitSetBy: "owner" }));
    expect(w.lineage.eventTurn("hook-run")).toBe(true);
  });
});

describe("a request's origin", () => {
  it("keeps an outside event's mark down a hand-off and a continuation, and gives a person's own line their own", () => {
    expect(requestWorkOrigin({ trigger: "webhook", event: true })).toEqual(OUTSIDE_EVENT);
    expect(requestWorkOrigin({ guest: true, handed: OUTSIDE_EVENT })).toEqual(OUTSIDE_EVENT);
    expect(requestWorkOrigin({ continued: OUTSIDE_EVENT })).toEqual(OUTSIDE_EVENT);
    expect(requestWorkOrigin({ trigger: "webhook" })).toEqual(OUTSIDE);
    expect(requestWorkOrigin({ guest: true, handed: OUTSIDE })).toEqual(OUTSIDE);
    expect(requestWorkOrigin({ line: { role: "user", kind: "text", text: "Summarise the payload above" } })).toEqual({ kind: "user", request: "Summarise the payload above" });
  });
});
