import { describe, expect, it } from "vitest";

import type { WorkSubject } from "../../shared/mandate.ts";
import { messengerSendId } from "../messenger-lines.ts";
import { personKeyOf } from "../person-key.ts";
import { createStartOrigin } from "./messenger-start-origin.ts";
import { createTurnActors, type TurnRecords } from "./turn-actor.ts";

const ANA = personKeyOf("ana"), DIEGO = personKeyOf("diego");
type Line = ReturnType<TurnRecords["lines"]>[number];
const said = (id: string, person: string, more: Partial<Line> = {}): Line => ({ id, role: "user", sender: { id: person }, ...more });
const KINDS: Record<string, WorkSubject["kind"]> = { r1: "routine", orphan: "routine", w1: "webhook", a1: "app", c1: "channel", t1: "messenger-trigger", waits: "routine", link: "messenger", agent: "external-agent" };

function world({ demands = {}, linked = [], groups = [] }: { demands?: Record<string, string>; linked?: string[]; groups?: string[] } = {}) {
  const turns = createTurnActors({
    lines: () => [said("ana", ANA), said("diego", DIEGO), said("far", ANA, { sendId: messengerSendId("k") }), said("api", ANA, { via: "api" })],
    root: (work) => (work.startsWith("after-") ? { id: work.slice(6), threadId: "t" } : undefined),
    handedFor: () => undefined, runAuthor: (run) => (run === "run-orphan" ? undefined : ANA), runItem: (run) => run.replace("run-", ""),
    routineOfWork: (work) => (work === "lost" ? "orphan" : undefined), routineAuthor: (id) => (id === "orphan" ? undefined : ANA), unconfirmed: (id) => id === "waits", unconfirmedRun: (run) => run === "run-waits",
    externalOfWork: (work) => (work === "outside" ? { id: "agent", person: ANA, beyond: [] } : undefined), externalPerson: () => ANA,
    contactOf: (thread) => (thread === "contact" ? { person: ANA, item: "link" } : undefined),
  });
  const origin = createStartOrigin({ turns, kindOf: (id) => KINDS[id], demandOf: ({ threadId }) => demands[threadId], linked: (thread) => linked.includes(thread), inGroup: (thread) => groups.includes(thread) });
  const of = (generation: string, threadId = "t") => origin({ botId: "orders", threadId, generation });
  const request = (generation: string, more: object = {}) => ({ generations: new Set([generation]), ...more });
  return {
    turns, of,
    asked: (generation: string, line: string, joined: string[] = [], thread = "t") => turns.directTurn(thread, generation, request(generation, { messageId: line }), { joined }),
    ran: (generation: string, item: string) => turns.directTurn("t", generation, request(generation, { automationRunId: `run-${item}` }), {}),
    /** Another bot goes on with what turn `generation` handed on. */
    handed: (generation: string) => { turns.directTurn("child", "h", undefined, { workId: `after-${generation}` }); return of("h", "child"); },
    woke: (generation: string, wake: Parameters<typeof turns.directTurn>[3]["wake"], thread = "t", more: object = {}) => turns.directTurn(thread, generation, request(generation, more), { wake }),
  };
}

describe("where a turn comes from", () => {
  it("is the order of the person who wrote it, on the web or through a messenger, and of nobody else's joined to it", () => {
    const { asked, of } = world();
    asked("web", "ana"); asked("far", "far"); asked("both", "ana", ["diego"]); asked("api", "api");
    expect(["web", "far", "both", "api"].map((id) => of(id))).toEqual([{ way: "order", person: ANA }, { way: "order", person: ANA }, null, null]);
  });

  it("is its automation, in the name of who answers for it", () => {
    const { ran, of } = world();
    for (const item of ["r1", "w1", "a1", "c1", "t1"]) {
      ran(item, item);
      expect(of(item)).toEqual({ way: "automation", person: ANA, automation: item });
    }
  });

  it("is nothing for an automation nobody answers for, that is not known, or whose words wait for the web", () => {
    const { ran, of, turns } = world();
    ran("orphan", "orphan"); ran("gone", "gone"); ran("waits", "waits"); ran("joined", "r1");
    turns.messengerJoins("t");
    expect(["orphan", "gone", "waits", "joined"].map((id) => of(id))).toEqual([null, null, null, null]);
  });

  it("is nothing for work handed on by an automation that lost its author", () => {
    const { turns, of } = world();
    turns.directTurn("child", "g", undefined, { workId: "lost" });
    expect([turns.automationOf("child", "g"), of("g", "child")]).toEqual(["orphan", null]);
  });

  it("goes with the work that is handed on: it is that of the first turn", () => {
    const people = world(), automations = world();
    people.asked("web", "ana");
    expect(people.handed("web"), "and says another bot handed it on").toEqual({ way: "order", person: ANA, passed: true });
    automations.ran("run", "r1");
    expect(automations.handed("run")).toEqual({ way: "automation", person: ANA, automation: "r1" });
  });

  it("is the bot's own when the server woke it for a demand, for a person, an automation or a contact", () => {
    const { woke, of } = world({ demands: { t: "d1", contact: "d2" } });
    woke("person", {}, "t", { origin: { kind: "user", request: "x", person: ANA } });
    woke("automation", { automation: "r1" });
    woke("contact", {}, "contact");
    expect([of("person"), of("automation"), of("contact", "contact")]).toEqual([
      { way: "own", demand: "d1", person: ANA }, { way: "own", demand: "d1", person: ANA, automation: "r1" }, { way: "own", demand: "d2", person: ANA },
    ]);
  });

  it("is nothing when it was woken and owes nothing, or for an automation whose words wait or that is gone", () => {
    const idle = world(), waiting = world({ demands: { t: "d1" } });
    idle.woke("person", {}, "t", { origin: { kind: "user", request: "x", person: ANA } });
    waiting.woke("waits", { automation: "waits" });
    waiting.woke("gone", { automation: "gone" });
    expect([idle.of("person"), waiting.of("waits"), waiting.of("gone")]).toEqual([null, null, null]);
  });

  it("is nothing in a group, for another agent through a link, for a contact, for an agent from outside, and when nobody recorded it", () => {
    const { asked, turns, of } = world({ linked: ["asked-by-agent"], groups: ["group"], demands: { group: "d", "asked-by-agent": "d" } });
    for (const thread of ["group", "asked-by-agent", "contact"]) asked("g", "ana", [], thread);
    turns.directTurn("child", "g", undefined, { workId: "outside" });
    expect(["group", "asked-by-agent", "contact", "child", "nowhere"].map((thread) => of("g", thread))).toEqual([null, null, null, null, null]);
  });
});
