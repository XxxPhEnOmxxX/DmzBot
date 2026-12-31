import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import type { WorkSubject } from "../../shared/mandate.ts";
import { OUTSIDE, type WorkOrigin } from "../peer-provenance.ts";
import { personKeyOf } from "../person-key.ts";
import { createActingPeople, HandedPeople } from "./acting-person.ts";
import { createStartOrigin } from "./messenger-start-origin.ts";
import { createTurnActors } from "./turn-actor.ts";

const ANA = personKeyOf("ana");
const dirs: string[] = [];
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });

type Request = NonNullable<ReturnType<Parameters<typeof createActingPeople>[0]["direct"]>>;
const KINDS: Record<string, WorkSubject["kind"]> = { r1: "routine", w1: "webhook", a1: "app", c1: "channel", t1: "messenger-trigger" };
/** What the server keeps of a hand-off and reads again, put together as in index.ts. The coordinator's node outlives a
 * restart; the turns and the requests do not. */
function server(dir: string, nodes: Record<string, WorkOrigin>, { gone = false, paused = false, unconfirmed = false, contact = false } = {}) {
  const requests = new Map<string, Request>(), lines = [{ id: "m", role: "user", at: 1, sender: { id: ANA } }];
  const turns = createTurnActors({
    lines: () => lines, root: (work) => (work in nodes ? { id: "first", threadId: "first" } : undefined), runAuthor: () => ANA, runItem: (run) => run.replace("run-", ""), routineAuthor: () => (gone ? undefined : ANA), pausedForAuthority: () => paused,
    unconfirmedRun: () => unconfirmed, externalPerson: () => ANA, contactOf: (thread) => (contact && thread === "first" ? { person: ANA, item: "l1" } : undefined),
    handedFor: (work) => people.askerOfWork(work), handedByMessenger: (work) => people.handedByMessenger(work),
    automationOfWork: (work) => people.automationOfWork(work),
    routineOfWork: (work) => { const origin = nodes[work]; return origin?.kind === "outside" ? origin.routine : undefined; },
  });
  const people = createActingPeople({
    store: { groupByThread: () => undefined, messagesFor: () => lines as never }, direct: (thread) => requests.get(thread), roomRun: () => undefined, handed: new HandedPeople(join(dir, "handed-people.json")),
    asker: (thread, generation) => (turns.byAutomation(thread, generation) ? null : turns.turnActorOf(thread, generation)), throughMessenger: turns.throughMessenger, automation: turns.automationKept,
  });
  const origin = createStartOrigin({ turns, kindOf: (id) => KINDS[id], demandOf: () => undefined, linked: () => false, inGroup: () => false });
  return {
    turns,
    began(more: object) {
      const request = { generation: "first", generations: new Set(["first"]), ...more } as unknown as Request;
      requests.set("first", request);
      turns.directTurn("first", "first", request as never, {});
    },
    handsOn: (thread: string, generation: string, work: string) => people.handOn({ threadId: thread, generation }, { id: work, rootId: "first" }),
    /** What the turn that does the work is, after a restart. */
    begins(work: string) {
      turns.directTurn(work, work, undefined, { workId: work });
      return { person: turns.turnActorOf(work, work), automation: turns.automationOf(work, work), byAutomation: turns.byAutomation(work, work), marked: turns.throughMessenger(work, work), askers: turns.askersOf(work, work) };
    },
    works: (work: string) => { turns.directTurn(work, work, undefined, { workId: work }); return origin({ botId: "b", threadId: work, generation: work }); },
  };
}

const at = () => { const dir = mkdtempSync(join(tmpdir(), "dmz-handed-")); dirs.push(dir); return dir; };

it.each([
  ["a webhook", { automation: "webhook", automationRunId: "run-w1" }, OUTSIDE, { way: "automation", person: ANA, automation: "w1" }],
  ["an app event", { automation: "app", automationRunId: "run-a1" }, OUTSIDE, { way: "automation", person: ANA, automation: "a1" }],
  ["an event channel", { automation: "channel", automationRunId: "run-c1" }, OUTSIDE, { way: "automation", person: ANA, automation: "c1" }],
  ["what wakes a bot from a channel", { automation: "channel", automationRunId: "run-t1" }, OUTSIDE, { way: "automation", person: ANA, automation: "t1" }],
  ["a routine", { automation: "schedule", automationRunId: "run-r1" }, { kind: "outside", routine: "r1" } as WorkOrigin, { way: "automation", person: ANA, automation: "r1" }],
  // `passed`: handed on, it is still their order, and never their own turn (what only that one may do stays out of it).
  ["a person", { messageId: "m" }, { kind: "user", request: "x" } as WorkOrigin, { way: "order", person: ANA, passed: true }],
])("work handed on by %s is the same after a restart, and never becomes its author's own request", (_name, request, kept, same) => {
  const dir = at(), nodes = { first: kept, child: kept, grandchild: kept }, first = server(dir, nodes);
  first.began(request);
  first.handsOn("first", "first", "child");
  expect(first.works("child")).toEqual(same);
  first.handsOn("child", "child", "grandchild");
  const again = server(dir, nodes);
  expect([again.works("child"), again.works("grandchild"), again.works("first")]).toEqual([same, same, same]);
  // And once it is handed on again by a turn that began after it.
  const later = { ...nodes, later: kept }, third = server(dir, later);
  third.works("child");
  third.handsOn("child", "child", "later");
  expect(server(dir, later).works("later")).toEqual(same);
});

describe("work of an automation that changed while the server was off", () => {
  const nodes = { first: OUTSIDE, child: OUTSIDE }, HOOK = { automation: "webhook", automationRunId: "run-w1" };
  const handed = (options = {}) => { const dir = at(), first = server(dir, nodes, options); first.began(HOOK); first.handsOn("first", "first", "child"); return dir; };

  it.each([["deleted", { gone: true }], ["paused, its author lacking what it takes", { paused: true }]])("is still its work, for nobody, when it was %s", (_how, options) => {
    expect(server(handed(), nodes, options).begins("child")).toEqual({ person: null, automation: "w1", byAutomation: true, marked: false, askers: [] });
  });

  it("keeps the mark of words nobody confirmed on the web, whatever the automation says now", () => {
    expect(server(handed({ unconfirmed: true }), nodes).begins("child")).toEqual({ person: ANA, automation: "w1", byAutomation: true, marked: true, askers: [] });
  });

  it("is nobody's when the file that kept it is gone or damaged", () => {
    const dir = handed();
    writeFileSync(join(dir, "handed-people.json"), "{");
    expect(server(dir, nodes).begins("child")).toEqual({ person: null, automation: undefined, byAutomation: false, marked: false, askers: [] });
  });
});

it("work handed on in the conversation of a contact stays its link's, by the link as it is now", () => {
  const dir = at(), nodes = { child: OUTSIDE }, first = server(dir, nodes, { contact: true });
  first.began({ messageId: "theirs" });
  first.handsOn("first", "first", "child");
  expect(server(dir, nodes, { contact: true }).begins("child")).toMatchObject({ person: ANA, automation: "l1", byAutomation: true });
  // Kept with the work, the link would lend its authority after the conversation stopped being its contact's.
  expect(server(dir, nodes).begins("child")).toMatchObject({ person: null, automation: undefined });
});

it("keeps the automation that first handed the work on, with its mark", () => {
  const file = join(at(), "handed-people.json"), kept = new HandedPeople(file);
  kept.recordAutomation("work-1", "w1", true);
  kept.recordAutomation("work-1", "w2");
  const again = new HandedPeople(file);
  expect([again.automation("work-1"), again.byMessenger("work-1")]).toEqual(["w1", true]);
});
