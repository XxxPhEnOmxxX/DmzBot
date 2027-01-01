import { describe, expect, it } from "vitest";

import { OUTSIDE, OUTSIDE_EVENT, requestWorkOrigin, type WorkOrigin } from "../peer-provenance.ts";
import type { RoutineRun } from "../routines.ts";
import { createOutsideLineage, outsideBorn, outsideEvent } from "./outside-lineage.ts";

function world() {
  const runs = new Map<string, RoutineRun>();
  const requests = new Map<string, WorkOrigin>();
  const lineage = createOutsideLineage({ activeRun: (threadId) => runs.get(threadId) ?? null, requestOrigin: (threadId) => requests.get(threadId), contact: (threadId) => threadId === "contact" });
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

it("counts every turn of an outside contact's conversation, which is born having read their messenger", () => {
  const { lineage, requests } = world();
  requests.set("contact", { kind: "user", request: "hi" });
  expect([lineage.eventRun("contact"), lineage.eventTurn("contact")]).toEqual([true, true]);
  expect(lineage.bornRead("contact")).toEqual({ kind: "messenger" });
  expect(outsideBorn("contact", () => ({ openedBy: { botId: "b", name: "B", at: 1, kind: "contact" } }))).toBe(true);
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

describe("a conversation born outside", () => {
  const born = (threads: Record<string, Parameters<typeof outsideBorn>[1] extends (threadId: string) => infer T ? T : never>, threadId = "chat") =>
    outsideBorn(threadId, (id) => threads[id]);

  it("is one a webhook or an entry channel opened", () => {
    expect(born({ chat: { outside: true } })).toBe(true);
    expect(born({ chat: { openedBy: { botId: "b", name: "B", at: 1, kind: "channel" } } })).toBe(true);
    expect(born({ chat: {} })).toBe(false);
    expect(born({}), "a room, or a conversation that is gone").toBe(false);
  });

  it("is also what came out of one: handed work, a thread the bot opened, a side chat and a copy", () => {
    const hook = { outside: true as const }, by = { botId: "b", name: "B", at: 1 };
    expect(born({ hook, chat: { openedBy: { ...by, kind: "work", threadId: "hook" } } })).toBe(true);
    expect(born({ hook, middle: { openedBy: { ...by, threadId: "hook" } }, chat: { openedBy: { ...by, parentThreadId: "middle" } } })).toBe(true);
    expect(born({ hook, chat: { sideOf: "hook" } })).toBe(true);
    expect(born({ hook, chat: { origin: { threadId: "hook", messageId: "m" } } })).toBe(true);
    expect(born({ person: {}, chat: { openedBy: { ...by, kind: "work", threadId: "person" } } })).toBe(false);
  });

  it("is not the Bot API's, whose clients the notice does not tell apart yet", () => {
    expect(born({ chat: { outside: true, botApi: true } })).toBe(false);
  });

  it("ends on records that point at each other", () => {
    expect(born({ chat: { sideOf: "other" }, other: { sideOf: "chat" } })).toBe(false);
  });
});

// What the conversation of a run is born having read (2026-12-13-13): its event, or what its script was woken with.
describe("what a run's conversation is born having read", () => {
  it("names the event or the script, and nothing for a clock run", () => {
    const w = world();
    w.runs.set("hook-run", webhookRun("hook-run"));
    w.runs.set("script-run", webhookRun("script-run", { triggerSource: "schedule", outside: true }));
    w.runs.set("clock-run", webhookRun("clock-run", { triggerSource: "schedule" }));
    expect(["hook-run", "script-run", "clock-run", "chat"].map((threadId) => w.lineage.bornRead(threadId)))
      .toEqual([{ kind: "event" }, { kind: "script" }, null, null]);
  });
});


// What the skills of the owner's own MCP server are hidden by: every way a bot opens a conversation from another is followed.
it("follows a conversation back to the outside one it was opened or asked from, and only to such a one", () => {
  const by = (more: object) => ({ openedBy: { botId: "b", name: "B", at: 1, ...more } });
  const tasks: Record<string, object> = {
    contact: by({ kind: "contact" }), channel: by({ kind: "channel" }), chat: {},
    "own-thread": by({ parentThreadId: "channel" }), delegated: by({ threadId: "contact", kind: "work" }), aside: { sideOf: "own-thread" },
    "of-chat": by({ parentThreadId: "chat" }), "asked-from-chat": by({ threadId: "chat", kind: "consult" }),
  };
  const outside = (threadId: string) => outsideBorn(threadId, (id) => tasks[id]);
  expect(["contact", "channel", "own-thread", "delegated", "aside"].filter(outside)).toEqual(["contact", "channel", "own-thread", "delegated", "aside"]);
  expect(["chat", "of-chat", "asked-from-chat"].filter(outside)).toEqual([]);
});
