import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { personKeyOf } from "../person-key.ts";
import { createChiefNotices } from "./chief-notices.ts";
import { createTeamOwners } from "./team-owners.ts";
import { configureUnitAccess } from "../unit-access.ts";

const BOB = "p_bobbobbobbobbobbobbobb", OLIVE = "p_oliveoliveoliveoliveo";

const unit = { parentId: null, defaultLevel: "chat" as const, archived: false, name: "g" };
beforeAll(() => configureUnitAccess({
  read: () => ({ units: new Map([["team", unit], ["ana", unit]]), people: new Map(), coordinators: new Map([["team", "bobs-chief"], ["ana", "anas-chief"]]) }),
  active: () => new Set(),
}));
afterAll(() => configureUnitAccess(null));

function fixture() {
  const bots = [
    { id: "bobs-chief", name: "Bob's Chief", unitId: "team", reportsTo: "bob@acme.test", threadId: "chief-main", tasks: [] as Array<{ threadId: string; title: string }> },
    { id: "fox", name: "Fox", unitId: "team", reportsTo: "bob@acme.test", threadId: "fox-main", tasks: [{ threadId: "fox-main", title: "Fox" }, { threadId: "fox-olive", title: "Olive and Fox" }] },
  ];
  const starters = new Map<string, string>([["fox-olive", OLIVE]]);
  const lines: Array<{ threadId: string; row: unknown }> = [];
  let made = 0;
  const store = {
    bots, bot: (id: string) => bots.find((one) => one.id === id),
    tasks: (id: string) => bots.find((one) => one.id === id)?.tasks ?? [],
    taskByThread: (id: string, threadId: string) => bots.find((one) => one.id === id)?.tasks.find((task) => task.threadId === threadId),
    groupByThread: () => undefined,
    createTask: (id: string, title: string) => {
      const task = { threadId: `notices-${++made}`, title };
      bots.find((one) => one.id === id)!.tasks.push(task);
      return task;
    },
    appendMessage: (threadId: string, row: unknown) => { lines.push({ threadId, row }); },
    messagesFor: () => [],
    activePath: () => [],
  };
  const notified: unknown[] = [];
  const startTurn = vi.fn(async (_botId: string, _text: string, _opts: { threadId: string }) => undefined);
  const notices = createChiefNotices({
    store: store as never, notify: (notification) => { notified.push(notification); }, threadBusy: () => false, botAtThreadCapacity: () => false,
    groupTurnActive: () => false, startTurn, assignerOf: () => undefined,
    routing: {
      askedPerson: (_botId, threadId) => starters.get(threadId) ?? BOB,
      personOf: (chief) => (chief.reportsTo === "bob@acme.test" ? BOB : null),
      startedBy: (threadId) => starters.get(threadId),
      open: (threadId, person) => { starters.set(threadId, person); },
    },
  });
  return { notices, notified, startTurn, starters, fox: bots[1]! };
}

describe("a Team Cloud Chief's notices", () => {
  it("reach the owner's Chief, in a notices chat of the owner's own", () => {
    const f = fixture();
    f.notices.reportIncident({ kind: "stalled", bot: f.fox as never, threadId: "fox-main", detail: "no activity for 20 minutes" });
    expect(f.startTurn).toHaveBeenCalledTimes(1);
    expect(f.startTurn.mock.calls[0]![0]).toBe("bobs-chief");
    const threadId = f.startTurn.mock.calls[0]![2].threadId;
    expect(f.starters.get(threadId)).toBe(BOB);
  });

  it("never carry someone else's private chat to the owner's Chief: that person is told instead", () => {
    const f = fixture();
    f.notices.reportIncident({ kind: "failed", bot: f.fox as never, threadId: "fox-olive", detail: "Olive's draft failed" });
    expect(f.startTurn).not.toHaveBeenCalled();
    expect(f.notified).toEqual([expect.objectContaining({ kind: "incident", threadId: "fox-olive" })]);
  });
});

describe("a server Chief's notices, wired through the bot owners", () => {
  const ANA = personKeyOf("ana"), ana = { key: ANA, id: "ana", name: "Ana", email: "ana@acme.test" };

  function server(reads: (threadId: string) => boolean) {
    const bots = [
      { id: "anas-chief", name: "Ana's Chief", unitId: "ana", reportsTo: ANA, threadId: "chief-main", tasks: [] as Array<{ threadId: string; title: string }> },
      { id: "fox", name: "Fox", unitId: "ana", reportsTo: ANA, threadId: "fox-main", tasks: [{ threadId: "fox-main", title: "Fox" }] },
    ];
    const starters = new Map<string, string>();
    const store = {
      bots, bot: (id: string) => bots.find((one) => one.id === id), tasks: (id: string) => bots.find((one) => one.id === id)?.tasks ?? [],
      taskByThread: (id: string, threadId: string) => bots.find((one) => one.id === id)?.tasks.find((task) => task.threadId === threadId),
      groupByThread: (threadId: string) => (threadId === "room-thread" ? { id: "r1", name: "Launch room" } : undefined),
      createTask: (id: string, title: string) => { const task = { threadId: "notices-1", title }; bots.find((one) => one.id === id)!.tasks.push(task); return task; },
      appendMessage: () => undefined, messagesFor: () => [], activePath: () => [],
    };
    const owners = createTeamOwners({
      store: () => store as never, audienceOf: () => "team", starters: { get: (id) => starters.get(id), set: (id, key) => { starters.set(id, key); } },
      serverPeople: { active: () => [ana], isActive: () => true }, sees: (_person, threadId) => reads(threadId),
    });
    const notified: unknown[] = [];
    const startTurn = vi.fn(async (_botId: string, _text: string, _opts: { threadId: string }) => undefined);
    const notices = createChiefNotices({ store: store as never, notify: (notification) => { notified.push(notification); }, threadBusy: () => false, botAtThreadCapacity: () => false,
      groupTurnActive: () => false, startTurn, assignerOf: () => undefined, routing: owners.noticeRouting });
    return { notices, notified, startTurn, fox: bots[1]! };
  }

  it("reach the owner's Chief from a room the owner reads", () => {
    const f = server(() => true);
    f.notices.reportIncident({ kind: "failed", bot: f.fox as never, threadId: "room-thread", detail: "the draft failed" });
    expect(f.startTurn).toHaveBeenCalledTimes(1);
  });

  it("never carry a room the owner cannot read, its name or its lines, to the owner's notices chat", () => {
    const f = server((threadId) => threadId !== "room-thread");
    f.notices.reportIncident({ kind: "failed", bot: f.fox as never, threadId: "room-thread", detail: "the draft failed" });
    expect(f.startTurn).not.toHaveBeenCalled();
    expect(f.notified).toEqual([expect.objectContaining({ kind: "incident", threadId: "room-thread" })]);
  });
});
