// `can` of a line's detail is what its action route would accept: asked of the real access rule and the real actions,
// action by action and reader by reader, and in each state that bars one.
import { expect, it, vi } from "vitest";

import { LINE_ACTIONS } from "../../shared/work-lines.ts";
import { createLineAccess, type Asker } from "./access.ts";
import { createLineActions } from "./actions.ts";
import { createLineHolds } from "./hold.ts";
import type { LineOrigin } from "./lines.ts";
import { testLines } from "./testing/test-lines.ts";

/** Who reads: what each may use without operating, and whether they operate. */
const PEOPLE = {
  chats: { uses: { ana: "act", item: "read", hall: "none", contact: "none" } },
  edits: { uses: { ana: "read", item: "read", hall: "read", contact: "none" } },
  member: { uses: { ana: "none", item: "read", hall: "act", contact: "none" } },
  operates: { uses: { ana: "none", item: "none", hall: "none", contact: "none" }, operator: true },
  administers: { uses: { ana: "none", item: "none", hall: "none", contact: "none" } },
} as const;
type Who = keyof typeof PEOPLE;
type Name = "ana" | "item" | "hall" | "contact";
const STATES = ["at work", "idle", "ended", "paused", "taken by another", "closed to them"] as const;

function world(state: (typeof STATES)[number]) {
  const registry = testLines().registry()!;
  const open = (thread: string, origin: LineOrigin, ref: string | null) => registry.startSession({ bot: "orders", origin, source: "ch", ref }, thread).id;
  const ids: Record<Name, string> = { ana: open("t-ana", "person", "p_ana"), item: open("t-item", "item", null), hall: open("t-hall", "room", "hall"), contact: open("t-contact", "contact", null) };
  const names = Object.fromEntries(Object.entries(ids).map(([name, id]) => [id, name])) as Record<string, Name>;
  const record = vi.fn();
  const access = createLineAccess({
    line: (id) => registry.line(id), ofThread: () => null, record,
    uses: (person, line) => PEOPLE[person as Who].uses[names[line.id]!],
    isOperator: (_bot, who) => "operator" in PEOPLE[who.slice("person:".length) as Who],
    privateTo: () => false,
    // Handed on from a line that is gone: nobody reads it on the web.
    roots: () => (state === "closed to them" ? ["gone"] : []),
  });
  const holds = createLineHolds({ registry: () => registry, lineOf: (thread) => registry.lineOfThread(thread)?.id ?? null, roomHeld: () => false, anyRoomHeld: () => false, operates: () => true, personName: () => "Olga", busy: () => false });
  if (state === "paused") for (const id of Object.values(ids)) holds.pause(id);
  if (state === "taken by another") for (const id of Object.values(ids)) holds.take(id, "someone-else");
  if (state === "ended") for (const name of Object.keys(ids)) registry.endSession(`t-${name}`, "done");
  const act = createLineActions({
    line: (id) => registry.line(id), holds, allows: access.allows, reachLine: access.reachLine,
    openSessions: (line) => registry.sessionsOf(line.id).filter(({ endedAt }) => endedAt === null).map(({ thread }) => thread),
    working: () => state === "at work", handedOn: () => false, takeOver: async () => {}, stop: async () => {}, end: () => {},
    holdRoom: () => {}, guide: () => {}, released: () => {}, flush: () => {},
  });
  return { act, ids, record };
}

const cases = STATES.flatMap((state) => (Object.keys(PEOPLE) as Who[]).map((who) => [state, who] as const));

it.each(cases)("names what the route would accept, and records nothing (%s, %s)", async (state, person) => {
  const who: Asker = { person };
  for (const name of ["ana", "item", "hall", "contact"] as const) {
    const asked = world(state), can = asked.act.can(who, asked.ids[name]);
    expect(asked.record).not.toHaveBeenCalled();
    for (const action of LINE_ACTIONS) {
      const { act, ids } = world(state), done = await act(who, ids[name], action, "Go on");
      expect([name, action, done.ok]).toEqual([name, action, can.includes(action)]);
    }
  }
});

it("is, at work, what each may do and no more", () => {
  const { act, ids } = world("at work");
  const of = (person: Who) => Object.fromEntries(Object.entries(ids).map(([name, id]) => [name, act.can({ person }, id).join(" ")]));
  expect(of("chats")).toEqual({ ana: "guide pause resume cancel", item: "", hall: "", contact: "" });
  expect(of("edits")).toEqual({ ana: "", item: "", hall: "", contact: "" });
  expect(of("member")).toEqual({ ana: "", item: "", hall: "pause resume cancel", contact: "" });
  expect(of("operates")).toEqual({ ana: "guide pause resume cancel take return", item: "guide pause resume cancel take return", hall: "pause resume cancel return", contact: "guide pause resume cancel take return" });
  expect(of("administers")).toEqual({ ana: "", item: "", hall: "", contact: "" });
});
