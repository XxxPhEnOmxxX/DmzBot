import { describe, expect, it } from "vitest";

import type { WorkOrigin } from "../peer-provenance.ts";
import { personKeyOf } from "../person-key.ts";
import { messengerSendId } from "../messenger-lines.ts";
import { actorOf, authorOrigin, createTurnActors, personOrigin, type TurnOrigin, type TurnRecords } from "./turn-actor.ts";

const ANA = personKeyOf("ana"), DIEGO = personKeyOf("diego");
type Line = ReturnType<TurnRecords["lines"]>[number];
const said = (id: string, person?: string, more: Partial<Line> = {}): Line => ({ id, role: "user", ...(person ? { sender: { id: person } } : {}), ...more });
const handedFor = (person?: string): WorkOrigin => ({ kind: "user", request: "File the notes", ...(person ? { person } : {}) });

function world(records: { contacts?: Record<string, { person: string | null; item?: string }>; unconfirmed?: string[]; threads?: Record<string, Line[]>; nodes?: Record<string, { id: string; rootId: string; root: string }>; handed?: Record<string, string>; routines?: Record<string, string>; far?: readonly string[]; authors?: Record<string, string>; runs?: Record<string, string>; items?: Record<string, string>; external?: Record<string, { id: string; person: string; beyond: string[] }>; reach?: Record<string, string> } = {}) {
  return createTurnActors({
    lines: (threadId) => records.threads?.[threadId] ?? [],
    root: (workId) => { const node = records.nodes?.[workId]; return node && { id: node.rootId, threadId: node.root }; },
    handedFor: (workId) => records.handed?.[workId],
    handedByMessenger: (workId) => records.far?.includes(workId) === true,
    routineOfWork: (workId) => records.routines?.[workId],
    routineAuthor: (routineId) => records.authors?.[routineId],
    runAuthor: (runId) => records.runs?.[runId],
    runItem: (runId) => records.items?.[runId],
    unconfirmed: (id) => records.unconfirmed?.includes(id) === true,
    unconfirmedRun: (runId) => records.unconfirmed?.includes(runId) === true,
    externalOfWork: (workId) => records.external?.[workId],
    contactOf: (threadId) => records.contacts?.[threadId],
    externalPerson: (id) => records.reach?.[id],
  });
}
const request = (generation: string, more: { messageId?: string; generations?: string[]; automation?: string; automationRunId?: string; origin?: WorkOrigin } = {}) =>
  ({ ...more, generations: new Set([...(more.generations ?? []), generation]) });

it("holds nothing administrative in an automation's turn while its words wait for its author, nor in what it hands on", () => {
  const turns = world({ unconfirmed: ["run-1", "r2"], runs: { "run-1": ANA, "run-3": ANA }, items: { "run-1": "r1", "run-3": "r3" }, authors: { r2: ANA, r3: ANA },
    routines: { lost: "r2", kept: "r3" }, nodes: { job: { id: "job", rootId: "g1", root: "t" } } });
  turns.directTurn("t", "g1", request("g1", { automationRunId: "run-1" }), {});
  turns.directTurn("t", "g3", request("g3", { automationRunId: "run-3" }), {});
  turns.directTurn("u", "job", undefined, { workId: "job" });
  turns.directTurn("u", "lost", undefined, { workId: "lost" });
  turns.directTurn("u", "kept", undefined, { workId: "kept" });
  turns.roomTurn("room", "g", { goalRun: { runId: "run-1" } });
  expect([["t", "g1"], ["t", "g3"], ["u", "job"], ["u", "lost"], ["u", "kept"], ["room", "g"]].map(([thread, turn]) => turns.throughMessenger(thread!, turn!)))
    .toEqual([true, false, true, true, false, true]);
  expect(turns.turnActorOf("t", "g1"), "still its author's").toBe(ANA);
});

describe("who asked for a turn", () => {
  it("is the person, an author, whoever the chain began with, or nobody", () => {
    const ana: TurnOrigin = { kind: "person", person: ANA };
    expect(actorOf(ana)).toBe(ANA);
    expect(actorOf({ kind: "author", person: DIEGO })).toBe(DIEGO);
    expect(actorOf({ kind: "none" })).toBeNull();
    expect(actorOf({ kind: "handoff", from: { kind: "handoff", from: ana } }), "three bots later").toBe(ANA);
    expect(actorOf({ kind: "handoff", from: { kind: "none" } })).toBeNull();
  });

  it("is a routine's or webhook's createdBy, and nobody without one", () => {
    expect(authorOrigin({ createdBy: DIEGO })).toEqual({ kind: "author", person: DIEGO });
    for (const item of [{}, null, undefined, { createdBy: "diego@acme.test" }]) expect(authorOrigin(item)).toEqual({ kind: "none" });
  });

  it("is whoever wrote the line, never a bot, another app, the bot's API or someone the server can't name", () => {
    expect(personOrigin([said("m", ANA)])).toEqual({ kind: "person", person: ANA });
    expect(personOrigin([said("m", ANA, { via: "call" })]), "a spoken line").toEqual({ kind: "person", person: ANA });
    const others: Array<Line | undefined> = [said("m"), said("m", "cli"), said("m", ANA, { role: "bot" }), said("m", ANA, { peerAsk: { botId: "b", name: "B" } }),
      said("m", ANA, { relayed: true }), said("m", ANA, { via: "api" }), undefined];
    for (const line of others) expect(personOrigin([line]), JSON.stringify(line)).toEqual({ kind: "none" });
    expect(personOrigin([])).toEqual({ kind: "none" });
  });

  it("is nobody when the lines that opened the turn are not all the same person's", () => {
    expect(actorOf(personOrigin([said("a", ANA), said("b", ANA)]))).toBe(ANA);
    expect(actorOf(personOrigin([said("a", ANA), said("b", DIEGO)]))).toBeNull();
    expect(actorOf(personOrigin([said("a", ANA), said("b")]))).toBeNull();
  });
});

describe("the record of a turn", () => {
  it("is written once as the turn begins: a second record for the same turn changes nothing", () => {
    const turns = world();
    turns.registerTurnActor("t", "g1", { kind: "person", person: ANA });
    turns.registerTurnActor("t", "g1", { kind: "person", person: DIEGO });
    expect(turns.turnActorOf("t", "g1")).toBe(ANA);
    turns.registerTurnActor("t", "g2", { kind: "none" });
    turns.registerTurnActor("t", "g2", { kind: "person", person: ANA });
    expect(turns.turnActorOf("t", "g2"), "nobody stays nobody").toBeNull();
  });

  it("holds for that turn of that conversation only", () => {
    const turns = world();
    turns.registerTurnActor("t", "g1", { kind: "person", person: ANA });
    expect(turns.turnActorOf("t", "g2")).toBeNull();
    expect(turns.turnActorOf("other", "g1")).toBeNull();
  });

  it("keeps a bounded number of turns, dropping the oldest", () => {
    const turns = world();
    for (let i = 0; i <= 20_000; i++) turns.registerTurnActor("t", `g${i}`, { kind: "person", person: ANA });
    expect(turns.turnActorOf("t", "g0")).toBeNull();
    expect(turns.turnActorOf("t", "g1")).toBe(ANA);
  });
});

describe("a one-on-one turn", () => {
  it("acts for the sender of the line that opened it, and for nobody when several people's lines did", () => {
    const turns = world({ threads: { t: [said("m1", DIEGO), said("m2", ANA), said("m3", ANA)] } });
    turns.directTurn("t", "g1", request("g1", { messageId: "m3" }), { joined: ["m2"] });
    expect(turns.turnActorOf("t", "g1")).toBe(ANA);
    turns.directTurn("t", "g2", request("g2", { messageId: "m3" }), { joined: ["m1", "m2"] });
    expect(turns.turnActorOf("t", "g2")).toBeNull();
  });

  it("keeps its person when someone else writes or answers in the middle, and its continuation keeps them too", () => {
    const thread = [said("m1", ANA)];
    const turns = world({ threads: { t: thread } });
    turns.directTurn("t", "g1", request("g1", { messageId: "m1" }), {});
    thread.push(said("m2", DIEGO));
    expect(turns.turnActorOf("t", "g1")).toBe(ANA);
    turns.directTurn("t", "g2", request("g2", { messageId: "m1", generations: ["g1"] }), {});
    expect(turns.turnActorOf("t", "g2")).toBe(ANA);
  });

  it("continues for nobody a request that began for nobody", () => {
    const turns = world({ threads: { t: [said("m1", DIEGO), said("m2", ANA)] } });
    turns.directTurn("t", "g1", request("g1", { messageId: "m2" }), { joined: ["m1"] });
    turns.directTurn("t", "g2", request("g2", { messageId: "m2", generations: ["g1"] }), {});
    expect(turns.turnActorOf("t", "g2")).toBeNull();
  });

  it("acts for nobody yet when a routine or a webhook started or continues it, whoever's line the conversation holds", () => {
    const turns = world({ threads: { t: [said("m1", ANA)] } });
    turns.directTurn("t", "g1", request("g1", { messageId: "m1", automation: "schedule" }), {});
    turns.directTurn("t", "g2", request("g2", { messageId: "m1", automationRunId: "run-1" }), {});
    expect(turns.turnActorOf("t", "g1")).toBeNull();
    expect(turns.turnActorOf("t", "g2")).toBeNull();
  });

  it("acts for whoever a conversation a bot opened was opened for, by the server's record", () => {
    const turns = world({ threads: { t: [said("m1", undefined, { peerAsk: { botId: "b", name: "B" } })] } });
    turns.directTurn("t", "g1", request("g1", { messageId: "m1", origin: handedFor(ANA) }), {});
    expect(turns.turnActorOf("t", "g1")).toBe(ANA);
    turns.directTurn("t", "g2", request("g2", { messageId: "m1", origin: handedFor() }), {});
    expect(turns.turnActorOf("t", "g2")).toBeNull();
  });
});

describe("work handed between bots", () => {
  const nodes = {
    child: { id: "child", rootId: "g1", root: "ana-chat" },
    grandchild: { id: "grandchild", rootId: "g1", root: "ana-chat" },
    g1: { id: "g1", rootId: "g1", root: "ana-chat" },
  };
  const threads = { "ana-chat": [said("m1", ANA)], second: [said("m9", DIEGO)], third: [] };

  it("acts for whoever asked in the chain's first turn, three bots later and after that turn ended", () => {
    const turns = world({ nodes, threads });
    turns.directTurn("ana-chat", "g1", request("g1", { messageId: "m1" }), {});
    turns.directTurn("second", "g2", request("g2"), { workId: "child" });
    turns.directTurn("third", "g3", request("g3"), { workId: "grandchild" });
    turns.roomTurn("room", "g4", undefined, "child");
    for (const [threadId, generation] of [["second", "g2"], ["third", "g3"], ["room", "g4"]] as const) expect(turns.turnActorOf(threadId, generation)).toBe(ANA);
    turns.directTurn("ana-chat", "g5", request("g5"), { workId: "g1" });
    expect(turns.turnActorOf("ana-chat", "g5"), "the first turn, resumed by a result").toBe(ANA);
  });

  it("acts for nobody when the chain began for nobody, whoever's line the work's own conversation holds", () => {
    const turns = world({ nodes, threads, handed: { child: DIEGO } });
    turns.registerTurnActor("ana-chat", "g1", { kind: "none" });
    turns.directTurn("second", "g2", request("g2", { messageId: "m9" }), { workId: "child" });
    expect(turns.turnActorOf("second", "g2")).toBeNull();
  });

  it("after a restart acts for the person the server saved with the work, and for nobody without one", () => {
    const turns = world({ nodes, threads, handed: { child: ANA } });
    turns.directTurn("second", "g2", request("g2", { messageId: "m9" }), { workId: "child" });
    turns.directTurn("third", "g3", request("g3", { messageId: "m9" }), { workId: "grandchild" });
    expect(turns.turnActorOf("second", "g2")).toBe(ANA);
    expect(turns.turnActorOf("third", "g3")).toBeNull();
  });
});

describe("work a routine handed on, after a restart (2026-12-17-30)", () => {
  const nodes = { child: { id: "child", rootId: "gr", root: "routine-chat" } };
  const fromRoutine: WorkOrigin = { kind: "outside", routine: "r1" };

  it("is still the routine's, acting for its author, and never a person's request", () => {
    const turns = world({ nodes, handed: { child: ANA }, routines: { child: "r1" }, authors: { r1: ANA } });
    turns.directTurn("second", "g2", request("g2", { messageId: "m9" }), { workId: "child" });
    turns.roomTurn("room", "g3", undefined, "child");
    turns.directTurn("opened", "g4", request("g4", { origin: fromRoutine }), {});
    for (const [threadId, generation] of [["second", "g2"], ["room", "g3"], ["opened", "g4"]] as const) {
      expect(turns.byAutomation(threadId, generation), threadId).toBe(true);
      expect(turns.turnActorOf(threadId, generation), threadId).toBe(ANA);
    }
  });

  it("stays the routine's when the routine has no author now: nobody's, not a person's", () => {
    const turns = world({ nodes, handed: { child: ANA }, routines: { child: "r1" } });
    turns.directTurn("second", "g2", request("g2"), { workId: "child" });
    expect(turns.byAutomation("second", "g2")).toBe(true);
    expect(turns.turnActorOf("second", "g2")).toBeNull();
  });
});

describe("a room turn", () => {
  const room = [said("m1", ANA, { queueId: "q1" }), said("m2", DIEGO, { queueId: "q2" }), said("m3", ANA, { queueId: "q3" })];

  it("acts for the sender of the line the run answers, goal steps included, and for nobody when the queue joined several people", () => {
    const turns = world({ threads: { room } });
    turns.roomTurn("room", "g1", { openingMessageId: "m3" });
    turns.roomTurn("room", "g2", { openingMessageId: "m3", queuedQueueIds: ["q1", "q3"] });
    turns.roomTurn("room", "g3", { openingMessageId: "m3", queuedQueueIds: ["q2", "q3"] });
    expect(turns.turnActorOf("room", "g1")).toBe(ANA);
    expect(turns.turnActorOf("room", "g2")).toBe(ANA);
    expect(turns.turnActorOf("room", "g3")).toBeNull();
  });

  it("acts for the author of the routine whose goal it works on, as an automation's turn, and hands that on (2026-12-23-39)", () => {
    const turns = world({ threads: { room: [said("goal"), ...room] }, runs: { "run-1": DIEGO }, nodes: { child: { id: "child", rootId: "g1", root: "room" } } });
    turns.roomTurn("room", "g1", { openingMessageId: "goal", goalRun: { runId: "run-1" } });
    turns.roomTurn("other", "g2", undefined, "child");
    expect([turns.turnActorOf("room", "g1"), turns.byAutomation("room", "g1")]).toEqual([DIEGO, true]);
    expect([turns.turnActorOf("other", "g2"), turns.byAutomation("other", "g2")]).toEqual([DIEGO, true]);
    turns.turnEnded("room", "g1", "t1");
    expect([turns.endedTurnActor("room", "t1"), turns.endedRequester("room", "t1")]).toEqual([DIEGO, null]);
  });

  it("acts for whoever set the goal themselves, and for nobody when its routine has no author now", () => {
    const turns = world({ threads: { room: [said("goal"), ...room] } });
    turns.roomTurn("room", "g1", { openingMessageId: "m3", goalRun: { runId: "goal-1" } });
    turns.roomTurn("room", "g2", { openingMessageId: "goal", goalRun: { runId: "run-gone" } });
    expect([turns.turnActorOf("room", "g1"), turns.byAutomation("room", "g1")]).toEqual([ANA, false]);
    expect(turns.turnActorOf("room", "g2")).toBeNull();
  });

  it("acts for nobody when no person's line opened the run", () => {
    const turns = world({ threads: { room: [said("m1")] } });
    turns.roomTurn("room", "g1", undefined);
    turns.roomTurn("room", "g2", {});
    turns.roomTurn("room", "g3", { openingMessageId: "m1" });
    for (const generation of ["g1", "g2", "g3"]) expect(turns.turnActorOf("room", generation)).toBeNull();
  });
});

describe("whose own request a turn is", () => {
  it("is the person who asked, however many hand-offs later", () => {
    const turns = world({ nodes: { child: { id: "child", rootId: "root", root: "t" } } });
    turns.registerTurnActor("t", "root", { kind: "person", person: ANA });
    turns.directTurn("work", "g2", undefined, { workId: "child" });
    expect(turns.askersOf("t", "root")).toEqual([ANA]);
    expect(turns.askersOf("work", "g2")).toEqual([ANA]);
  });

  it("is nobody's for an automation's turn, a turn nobody asked for and a turn never recorded", () => {
    const turns = world();
    turns.registerTurnActor("t", "g1", { kind: "author", person: DIEGO });
    turns.registerTurnActor("t", "g2", { kind: "handoff", from: { kind: "author", person: DIEGO } });
    turns.registerTurnActor("t", "g3", { kind: "none" });
    for (const generation of ["g1", "g2", "g3", "g4"]) expect(turns.askersOf("t", generation), generation).toEqual([]);
  });

  it("is everyone whose own lines were joined into it, though it then acts for nobody", () => {
    const turns = world({ threads: { t: [said("a", ANA), said("b", DIEGO), said("c"), said("d", ANA)] } });
    turns.directTurn("t", "g1", request("g1", { messageId: "a" }), { joined: ["b", "c", "d"] });
    expect(turns.turnActorOf("t", "g1")).toBeNull();
    expect(turns.askersOf("t", "g1")).toEqual([ANA, DIEGO]);
  });
});

describe("the automation behind a turn", () => {
  const authored = { routines: { w1: "r1" }, authors: { r1: DIEGO }, runs: { run1: DIEGO }, items: { run1: "r1" } };

  it("is the run's, whoever the turn was handed to, also after a restart", () => {
    const turns = world(authored);
    turns.directTurn("t", "g1", request("g1", { automationRunId: "run1" }), {});
    expect(turns.automationOf("t", "g1")).toBe("r1");
    turns.directTurn("other", "g2", request("g2", { origin: { kind: "outside", routine: "r1" } as WorkOrigin }), {});
    expect(turns.automationOf("other", "g2")).toBe("r1");
    turns.directTurn("third", "g3", undefined, { workId: "w1" });
    expect(turns.automationOf("third", "g3")).toBe("r1");
  });

  it("is a room goal's routine, and nothing for a person's turn", () => {
    const turns = world({ ...authored, threads: { room: [said("m", ANA)] } });
    turns.roomTurn("room", "g1", { goalRun: { runId: "run1" } });
    expect(turns.automationOf("room", "g1")).toBe("r1");
    turns.roomTurn("room", "g2", { openingMessageId: "m" });
    expect(turns.automationOf("room", "g2")).toBeUndefined();
  });
});

describe("who wrote the lines that opened this very turn", () => {
  it("is the person, and nobody for handed-on work or an automation", () => {
    const turns = world({ threads: { t: [said("a", ANA)] }, runs: { run1: DIEGO } });
    turns.directTurn("t", "g1", request("g1", { messageId: "a" }), {});
    expect(turns.ownLineOf("t", "g1")).toBe(ANA);
    turns.directTurn("t", "g2", request("g2", { origin: handedFor(ANA) }), {});
    expect([turns.turnActorOf("t", "g2"), turns.ownLineOf("t", "g2")]).toEqual([ANA, null]);
    turns.directTurn("t", "g3", request("g3", { automationRunId: "run1" }), {});
    expect(turns.ownLineOf("t", "g3")).toBeNull();
  });
});

describe("work handed on by an agent from outside", () => {
  const nodes = { child: { id: "child", rootId: "root", root: "src" } };
  const external = { child: { id: "xa_one", person: ANA, beyond: [] as string[] } };

  it("acts for its responsible as unattended work, and names the agent", () => {
    const turns = world({ nodes, external, reach: { xa_one: ANA } });
    turns.directTurn("t", "g1", undefined, { workId: "child" });
    expect(turns.turnActorOf("t", "g1")).toBe(ANA);
    expect(turns.byAutomation("t", "g1")).toBe(true);
    expect(turns.automationOf("t", "g1")).toBe("xa_one");
    expect(turns.ownLineOf("t", "g1")).toBeNull();
    expect(turns.askersOf("t", "g1")).toEqual([]);
  });

  it("acts for nobody from the moment the responsible can't, or is another", () => {
    const reach: Record<string, string> = { xa_one: ANA };
    const turns = world({ nodes, external, reach });
    turns.directTurn("t", "g1", undefined, { workId: "child" });
    delete reach.xa_one;
    expect(turns.turnActorOf("t", "g1")).toBeNull();
    expect(turns.byAutomation("t", "g1")).toBe(true);
    reach.xa_one = DIEGO;
    expect(turns.turnActorOf("t", "g1")).toBeNull();
    reach.xa_one = ANA;
    expect(turns.turnActorOf("t", "g1")).toBe(ANA);
  });
});

describe("a turn of an outside contact's conversation", () => {
  const nodes = { child: { id: "child", rootId: "gone", root: "talk" } };
  it("is the link's work, for whoever answers for it, and no person's request, whoever wrote the line", () => {
    const turns = world({ contacts: { talk: { person: ANA, item: "link" } }, reach: { link: ANA }, threads: { talk: [said("m1"), said("m2", DIEGO)] } });
    turns.directTurn("talk", "g1", request("g1", { messageId: "m1" }), {});
    turns.directTurn("talk", "g2", request("g2", { messageId: "m2" }), {});
    for (const generation of ["g1", "g2"]) {
      expect(turns.byAutomation("talk", generation)).toBe(true);
      expect(turns.automationOf("talk", generation)).toBe("link");
      expect(turns.askersOf("talk", generation)).toEqual([]);
      expect(turns.turnActorOf("talk", generation)).toBe(ANA);
      expect(turns.throughMessenger("talk", generation), "nothing administrative").toBe(true);
    }
  });

  it("stays so when the server wakes the bot there, with nobody in it", () => {
    const turns = world({ contacts: { talk: { person: ANA, item: "link" } }, reach: { link: ANA }, authors: { r1: DIEGO } });
    turns.directTurn("talk", "g1", request("g1"), { wake: { automation: "r1" } });
    expect(turns.woken("talk", "g1")).toBe(true);
    expect(turns.automationOf("talk", "g1")).toBe("link");
    expect(turns.throughMessenger("talk", "g1")).toBe(true);
  });

  it("acts for nobody once they no longer answer for it, or nobody does", () => {
    const reach: Record<string, string> = { link: ANA }, turns = world({ contacts: { talk: { person: ANA, item: "link" }, shut: { person: null } }, reach });
    turns.directTurn("talk", "g1", request("g1"), {});
    turns.directTurn("shut", "g1", request("g1"), {});
    delete reach.link;
    expect([turns.turnActorOf("talk", "g1"), turns.turnActorOf("shut", "g1")]).toEqual([null, null]);
    expect(turns.byAutomation("shut", "g1"), "still nobody's request").toBe(true);
    expect(turns.automationOf("shut", "g1")).toBeUndefined();
  });

  it("stays so in the work it hands on, after a restart too, whatever person was saved with that work", () => {
    const turns = world({ nodes, contacts: { talk: { person: ANA, item: "link" } }, reach: { link: ANA }, handed: { child: ANA } });
    turns.directTurn("elsewhere", "g1", undefined, { workId: "child" });
    expect(turns.byAutomation("elsewhere", "g1")).toBe(true);
    expect(turns.automationOf("elsewhere", "g1")).toBe("link");
    expect(turns.askersOf("elsewhere", "g1")).toEqual([]);
    expect(turns.throughMessenger("elsewhere", "g1")).toBe(true);
  });
});

describe("a turn asked for through a messenger", () => {
  const FAR = messengerSendId("k".repeat(43));
  const far = (id: string) => said(id, ANA, { sendId: FAR });

  it("is known by any line it began with, still the person's, and one written on the web is not", () => {
    const turns = world({ threads: { t: [said("web", ANA), far("far")] } });
    turns.directTurn("t", "g1", request("g1", { messageId: "web" }), {});
    turns.directTurn("t", "g2", request("g2", { messageId: "far" }), {});
    turns.directTurn("t", "g3", request("g3", { messageId: "web" }), { joined: ["far"] });
    expect(["g1", "g2", "g3", "none"].map((turn) => turns.throughMessenger("t", turn))).toEqual([false, true, true, false]);
    expect(turns.turnActorOf("t", "g2")).toBe(ANA);
  });

  it("is told of the last turn a conversation had, and of the chain some work is of, for what is set up after it", () => {
    const nodes = { w: { id: "w", rootId: "g", root: "t" }, own: { id: "own", rootId: "g0", root: "t" } };
    const turns = world({ threads: { t: [said("web", ANA), far("far")], u: [said("here", ANA)] }, nodes });
    expect(turns.lastThroughMessenger("t")).toBe(false);
    turns.directTurn("t", "g0", request("g0", { messageId: "web" }), {});
    expect(turns.lastThroughMessenger("t")).toBe(false);
    turns.directTurn("t", "g", request("g", { messageId: "far" }), {});
    turns.directTurn("u", "g1", request("g1", { messageId: "here" }), {});
    expect([turns.lastThroughMessenger("t"), turns.lastThroughMessenger("u"), turns.lastThroughMessenger("u", "w"), turns.lastThroughMessenger("t", "own")]).toEqual([true, false, true, false]);
  });

  it("goes on in what continues it and in the work it hands on, however many bots later and after a restart", () => {
    const threads = { t: [far("far")] }, nodes = { w: { id: "w", rootId: "g", root: "t" }, x: { id: "x", rootId: "gone", root: "t" } };
    const turns = world({ threads, nodes, handed: { x: ANA }, far: ["x"] });
    turns.directTurn("t", "g", request("g", { messageId: "far" }), {});
    turns.directTurn("t", "g+", request("g+", { generations: ["g"] }), {});
    turns.directTurn("other", "h", undefined, { workId: "w" });
    turns.directTurn("other", "after", undefined, { workId: "x" });
    turns.directTurn("opened", "o", request("o", { origin: { kind: "user", request: "do it", person: ANA, messenger: true } }), {});
    for (const [thread, turn] of [["t", "g+"], ["other", "h"], ["other", "after"], ["opened", "o"]] as const) {
      expect(turns.throughMessenger(thread, turn), turn).toBe(true);
      expect(turns.turnActorOf(thread, turn), turn).toBe(ANA);
    }
  });

  it("is also one a messenger's line joined while it ran, until it is known that it did not join", () => {
    const turns = world({ threads: { t: [said("web", ANA)] } });
    turns.directTurn("t", "g", request("g", { messageId: "web" }), {});
    const leave = turns.messengerJoins("t");
    expect(turns.throughMessenger("t", "g")).toBe(true);
    leave();
    expect(turns.throughMessenger("t", "g")).toBe(false);
    turns.messengerJoins("t");
    turns.messengerJoins("t")();
    expect(turns.throughMessenger("t", "g"), "the first one did join").toBe(true);
    turns.directTurn("t", "h", request("h", { messageId: "web" }), {});
    expect(turns.throughMessenger("t", "h")).toBe(false);
    expect(() => turns.messengerJoins("nowhere")()).not.toThrow();
  });

  it("goes on in what continues a request joined after its first turn", () => {
    const turns = world({ threads: { t: [said("web", ANA)] } });
    turns.directTurn("t", "g", request("g", { messageId: "web" }), {});
    turns.directTurn("t", "g+", request("g+", { generations: ["g"] }), {});
    turns.messengerJoins("t");
    turns.directTurn("t", "g++", request("g++", { generations: ["g", "g+"] }), {});
    expect(["g", "g+", "g++"].map((turn) => turns.throughMessenger("t", turn))).toEqual([false, true, true]);
  });
});

describe("a turn the server woke a bot for", () => {
  const nodes = { child: { id: "child", rootId: "g1", root: "t" } };

  it("holds nothing administrative while its automation waits for its author, nor for what came of words that did", () => {
    const outside = { kind: "outside", event: true } as const, far = { ...outside, messenger: true } as const;
    const turns = world({ unconfirmed: ["waits"], authors: { waits: DIEGO, fine: DIEGO } });
    turns.directTurn("t", "g1", request("g1", { origin: outside }), { wake: { automation: "waits", origin: outside } });
    turns.directTurn("t", "g2", request("g2", { origin: outside }), { wake: { automation: "fine", origin: outside } });
    turns.directTurn("t", "g3", request("g3", { origin: far }), { wake: { automation: "fine", origin: far } });
    turns.roomTurn("t", "g4", { wake: { automation: "waits", origin: outside } });
    turns.roomTurn("t", "g5", { wake: { automation: "fine", origin: far } });
    turns.roomTurn("t", "g6", { wake: { person: ANA, origin: { ...handedFor(), messenger: true } as WorkOrigin } });
    expect(["g1", "g2", "g3", "g4", "g5", "g6"].map((id) => [turns.throughMessenger("t", id), turns.woken("t", id)]))
      .toEqual([[true, true], [false, true], [true, true], [true, true], [true, true], [true, true]]);
  });

  it("is told apart, with what it hands on, and still acts for the person or the automation it is for", () => {
    const turns = world({ nodes, authors: { c1: DIEGO } });
    turns.directTurn("t", "g1", request("g1", { origin: handedFor(ANA) }), { wake: {} });
    turns.directTurn("t2", "g2", undefined, { workId: "child" });
    expect([turns.woken("t", "g1"), turns.woken("t2", "g2")]).toEqual([true, true]);
    expect([turns.turnActorOf("t", "g1"), turns.askersOf("t2", "g2"), turns.byAutomation("t", "g1")]).toEqual([ANA, [ANA], false]);
    turns.directTurn("t3", "g3", request("g3", { origin: { kind: "outside", event: true } }), { wake: { automation: "c1" } });
    expect([turns.woken("t3", "g3"), turns.byAutomation("t3", "g3"), turns.automationOf("t3", "g3"), turns.turnActorOf("t3", "g3")]).toEqual([true, true, "c1", DIEGO]);
  });

  it("is no other turn: neither the person's next one there, nor work a person's turn handed on", () => {
    const turns = world({ nodes, threads: { t: [said("m", ANA)] } });
    turns.directTurn("t", "g0", request("g0", { origin: handedFor(ANA) }), { wake: {} });
    turns.directTurn("t", "g1", request("g1", { messageId: "m" }), {});
    turns.directTurn("t2", "g2", undefined, { workId: "child" });
    expect([turns.woken("t", "g1"), turns.woken("t2", "g2"), turns.woken("t", "none")]).toEqual([false, false, false]);
  });

  it("is known by what is saved with the work once the first turn is gone", () => {
    const turns = createTurnActors({ lines: () => [], root: () => undefined, handedFor: () => ANA, routineAuthor: (id) => (id === "c1" ? DIEGO : undefined), unconfirmed: (id) => id === "c1",
      wokenWork: (workId) => (workId === "a" ? {} : workId === "b" ? { automation: "c1" } : undefined) });
    for (const id of ["a", "b", "c"]) turns.directTurn("t", id, undefined, { workId: id });
    expect(["a", "b", "c"].map((id) => [turns.woken("t", id), turns.turnActorOf("t", id), turns.automationOf("t", id)])).toEqual([[true, ANA, undefined], [true, DIEGO, "c1"], [false, ANA, undefined]]);
    expect(["a", "b", "c"].map((id) => turns.throughMessenger("t", id)), "its automation still waits for its author").toEqual([false, true, false]);
  });

  it("acts for nobody in a room, and is still held to what its person may let a bot do", () => {
    const turns = world();
    turns.roomTurn("t", "g1", { wake: { person: ANA } });
    expect([turns.woken("t", "g1"), turns.turnActorOf("t", "g1"), turns.askersOf("t", "g1")]).toEqual([true, null, [ANA]]);
  });
});

it("tells a turn the person's own message began from one a bot passed on, and from one nobody began", () => {
  const turns = createTurnActors({
    lines: (threadId) => (threadId === "two" ? [said("m1", ANA), said("m2", DIEGO)] : [said("m1", ANA)]), root: () => undefined, handedFor: (id) => (id === "asked" ? ANA : undefined),
    runAuthor: () => ANA, contactOf: (threadId) => (threadId === "outside" ? { person: ANA, item: "link" } : undefined), externalPerson: () => ANA,
    routineOfWork: (id) => (id === "routine" ? "r1" : undefined), routineAuthor: () => ANA, wokenWork: (id) => (id === "woken" ? {} : undefined),
  });
  turns.directTurn("t", "own", request("own", { messageId: "m1" }), {});
  turns.directTurn("t", "again", request("again", { messageId: "m1", generations: ["own"] }), {});
  turns.directTurn("t", "asked", undefined, { workId: "asked" });
  turns.directTurn("two", "both", request("both", { messageId: "m1" }), { joined: ["m2"] });
  turns.directTurn("t", "run", request("run", { automationRunId: "run-1" }), {});
  turns.directTurn("t", "routine", undefined, { workId: "routine" });
  turns.directTurn("t", "woken", undefined, { workId: "woken" });
  turns.directTurn("t", "wake", request("wake", { messageId: "m1" }), { wake: {} });
  turns.directTurn("outside", "contact", request("contact", { messageId: "m1" }), {});
  const from = (thread: string, id: string) => turns.beganBy(thread, id);
  expect([from("t", "own"), from("t", "again"), from("t", "asked")]).toEqual(["own", "own", "passed"]);
  // Two people's lines are nobody's request: it acts for neither.
  expect([from("two", "both"), from("t", "run"), from("t", "routine"), from("t", "woken"), from("t", "wake"), from("outside", "contact"), from("t", "unknown")]).toEqual(Array(7).fill("nobody"));
});
