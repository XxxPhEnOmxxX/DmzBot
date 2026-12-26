// With no Chief of Staff of its department, a bot's problems reach its group's coordinator, or the one above, as long as
// that one may hear the conversation (ADR 0033, 2026-12-13-11).
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { configureUnitAccess } from "../unit-access.ts";
import { createChiefNotices } from "./chief-notices.ts";

const unit = (parentId: string | null) => ({ parentId, defaultLevel: "chat" as const, archived: false, name: "g" });

function fixture(more: Array<Record<string, unknown>> = [], privateThread = false) {
  const bot = (id: string, unitId: string, extra: object = {}) => ({ id, name: id, unitId, threadId: `${id}-main`, tasks: [{ threadId: `${id}-main`, title: id }], ...extra });
  const bots = [bot("clerk", "sales"), bot("sales-lead", "sales"), bot("ops-lead", "ops"), bot("top", "company"), ...more] as Array<ReturnType<typeof bot>>;
  let made = 0;
  const store = {
    bots, bot: (id: string) => bots.find((one) => one.id === id), tasks: (id: string) => bots.find((one) => one.id === id)?.tasks ?? [],
    taskByThread: (id: string, threadId: string) => bots.find((one) => one.id === id)?.tasks.find((task) => task.threadId === threadId),
    groupByThread: () => undefined,
    createTask: (id: string, title: string) => { const task = { threadId: `notices-${++made}`, title }; bots.find((one) => one.id === id)!.tasks.push(task); return task; },
    appendMessage: () => undefined, messagesFor: () => [], activePath: () => [],
  };
  const notified: unknown[] = [];
  const startTurn = vi.fn(async (_botId: string, _text: string, _opts: { threadId: string }) => undefined);
  const notices = createChiefNotices({
    store: store as never, notify: (one) => { notified.push(one); }, threadBusy: () => false, botAtThreadCapacity: () => false,
    groupTurnActive: () => false, startTurn, assignerOf: () => undefined, privateThread: () => privateThread,
  });
  const fail = (id: string) => notices.reportIncident({ kind: "stalled", bot: bots.find((one) => one.id === id) as never, threadId: `${id}-main`, detail: "no activity" });
  return { fail, startTurn, notified };
}

describe("a problem in a group with no Chief of Staff", () => {
  let coordinators = new Map([["sales", "sales-lead"], ["ops", "ops-lead"], ["company", "top"]]);
  beforeAll(() => configureUnitAccess({
    read: () => ({ units: new Map([["company", unit(null)], ["sales", unit("company")], ["ops", unit("company")]]), people: new Map(), coordinators }),
    active: () => new Set(),
  }));
  afterAll(() => configureUnitAccess(null));

  it("reaches the coordinator of the bot's group, which may retry it", () => {
    const f = fixture();
    f.fail("clerk");
    expect(f.startTurn.mock.calls.map((call) => call[0])).toEqual(["sales-lead"]);
    expect(f.startTurn.mock.calls[0]![1]).toContain("retry_thread");
  });

  it("climbs to the group above when its own has none, and never crosses to a sibling", () => {
    coordinators = new Map([["ops", "ops-lead"], ["company", "top"]]);
    const f = fixture();
    f.fail("clerk");
    expect(f.startTurn.mock.calls.map((call) => call[0])).toEqual(["top"]);
    coordinators = new Map([["ops", "ops-lead"]]);
    const alone = fixture();
    alone.fail("clerk");
    expect(alone.startTurn).not.toHaveBeenCalled();
    expect(alone.notified).toHaveLength(1);
    coordinators = new Map([["sales", "sales-lead"], ["ops", "ops-lead"], ["company", "top"]]);
  });

  it("still goes to the department's Chief of Staff where there is one", () => {
    const f = fixture([{ id: "boss", name: "boss", chiefOfStaff: true, threadId: "boss-main", tasks: [] }]);
    f.fail("clerk");
    expect(f.startTurn.mock.calls.map((call) => call[0])).toEqual(["boss"]);
  });

  it("does not send a Chief's own problem to a coordinator", () => {
    const f = fixture([{ id: "boss", name: "boss", unitId: "sales", chiefOfStaff: true, threadId: "boss-main", tasks: [{ threadId: "boss-main", title: "boss" }] }]);
    f.fail("boss");
    expect(f.startTurn).not.toHaveBeenCalled();
  });

  it("never carries a private conversation to a coordinator that may not hear it", () => {
    const f = fixture([], true);
    f.fail("clerk");
    expect(f.startTurn).not.toHaveBeenCalled();
    expect(f.notified).toHaveLength(1);
  });
});

describe("the place's own DmzBot, with no Chief of Staff", () => {
  const dmz = { id: "dmz", name: "DmzBot", defaultBot: {}, threadId: "dmz-main", tasks: [] };

  it("hears a bot in no group, and never passes over a group's coordinator", () => {
    configureUnitAccess({
      read: () => ({ units: new Map([["sales", unit(null)]]), people: new Map(), coordinators: new Map([["sales", "sales-lead"]]) }),
      active: () => new Set(),
    });
    try {
      const loose = fixture([dmz, { id: "loose", name: "loose", threadId: "loose-main", tasks: [{ threadId: "loose-main", title: "loose" }] }]);
      loose.fail("loose");
      const grouped = fixture([dmz]);
      grouped.fail("clerk");
      expect([loose, grouped].map((f) => f.startTurn.mock.calls.map((call) => call[0]))).toEqual([["dmz"], ["sales-lead"]]);
    } finally { configureUnitAccess(null); }
  });
});
