import { expect, it, vi } from "vitest";

import { createLineActions } from "./actions.ts";
import type { Asker, LineAction } from "./access.ts";
import type { LineOrigin } from "./lines.ts";
import { testLines } from "./testing/test-lines.ts";
import { createLineHolds } from "./hold.ts";

const OP: Asker = { person: "p_op" }, ANA: Asker = { person: "p_ana" };

function world() {
  const registry = testLines().registry()!, did: string[] = [], working = new Set<string>(), handed = new Set<string>(), recorded: string[] = [], rooms = new Set<string>();
  const open = (thread: string, origin: LineOrigin, ref: string | null = null) => registry.startSession({ bot: "orders", origin, source: "ch", ref }, thread).id;
  const ids = { item: open("t-item", "item"), ana: open("t-ana", "person", "p_ana"), hall: open("t-hall", "room", "hall") };
  const holds = createLineHolds({ registry: () => registry, lineOf: (thread) => registry.lineOfThread(thread)?.id ?? null, roomHeld: ({ ref }) => rooms.has(ref!), anyRoomHeld: () => rooms.size > 0, operates: () => true, released: () => {} });
  let writes = true;
  const allows = (who: Asker, id: string, action: LineAction) => who.person === "p_op" || who.person === "p_two" ? "operator" as const : who.person === "p_ana" && id === ids.ana && action !== "take" && action !== "return" ? "own" as const : null;
  const act = createLineActions({
    line: (id) => registry.line(id), holds, allows, reachLine: (who, id, action) => { if (allows(who, id, action) === null || !writes) return { ok: false }; recorded.push(`${who.person} ${action}`); return { ok: true }; },
    openSessions: (line) => registry.sessionsOf(line.id).filter(({ endedAt }) => endedAt === null).map(({ thread }) => thread),
    working: (_bot, thread) => working.has(thread), handedOn: (thread) => handed.has(thread),
    takeOver: async (_bot, thread) => { did.push(`take over ${thread}`); working.delete(thread); },
    stop: async (_bot, thread) => { did.push(`stop ${thread}`); working.delete(thread); }, end: (thread, _person, by) => { did.push(`end ${thread}`); registry.endSession(thread, "cancelled", undefined, by); },
    holdRoom: (line, held) => { did.push(`room ${held}`); if (held) rooms.add(line.ref!); else rooms.delete(line.ref!); },
    guide: ({ thread, text, how }) => { did.push(`guide ${thread} ${how}: ${text}`); }, released: ({ id }) => { did.push(`released ${id === ids.item ? "item" : id === ids.ana ? "ana" : "hall"}`); }, flush: (_bot, threads) => { did.push(`flush ${threads.join()}`); },
    acted: vi.fn(),
  });
  return { act, ids, did, working, handed, recorded, holds, open, registry, failRecord: () => { writes = false; } };
}

it("pauses and resumes, recorded once and changing nothing when asked again", async () => {
  const { act, ids, did, recorded, holds } = world();
  expect([await act(OP, ids.item, "pause"), await act(OP, ids.item, "pause")]).toEqual([{ ok: true, changed: true }, { ok: true, changed: false }]);
  expect(holds.heldLine("t-item")).toBe("paused");
  expect([await act(OP, ids.item, "resume"), await act(OP, ids.item, "resume")]).toEqual([{ ok: true, changed: true }, { ok: true, changed: false }]);
  expect([recorded, did]).toEqual([["p_op pause", "p_op resume"], ["released item"]]);
});

it("changes nothing without the right or the record, and says no more than that nothing is there", async () => {
  const { act, ids, holds, did, failRecord } = world(), missing = { ok: false, why: "missing" };
  expect([await act(ANA, ids.item, "pause"), await act(ANA, ids.ana, "take"), await act(OP, "gone", "pause"), await act({ person: "p_bo" }, ids.item, "guide", " ")]).toEqual([missing, missing, missing, missing]);
  failRecord();
  expect(await act(OP, ids.item, "pause")).toEqual(missing);
  expect([holds.heldLine("t-item"), did]).toEqual([null, []]);
});

it("cancels: stops the turn and ends the session, so the next event opens another; a person's conversation only stops", async () => {
  const { act, ids, did, working, registry } = world();
  working.add("t-item");
  expect([await act(OP, ids.item, "cancel"), await act(OP, ids.item, "cancel")]).toEqual([{ ok: true, changed: true }, { ok: true, changed: false }]);
  expect(did).toEqual(["stop t-item", "end t-item"]);
  expect(registry.sessionsOf(ids.item)[0]).toMatchObject({ outcome: "cancelled" });
  expect(registry.eventsOf("orders").at(-1)).toMatchObject({ kind: "cancelled", actor: "person:p_op" });
  did.length = 0;
  expect(await act(ANA, ids.ana, "cancel"), "nothing works there").toEqual({ ok: true, changed: false });
  working.add("t-ana");
  expect(await act(ANA, ids.ana, "cancel")).toEqual({ ok: true, changed: true });
  expect(did).toEqual(["stop t-ana"]);
});

it("cancels what was handed on from it too, with no turn of its own running", async () => {
  const { act, ids, did, handed } = world();
  handed.add("t-item").add("t-ana");
  expect([await act(OP, ids.item, "take"), await act(OP, ids.item, "cancel"), await act(ANA, ids.ana, "cancel")]).toEqual(Array(3).fill({ ok: true, changed: true }));
  expect(did, "taking it over stops none of it").toEqual(["flush t-item", "stop t-item", "end t-item", "stop t-ana"]);
});

it("takes a line over from the bot at work, one operator at a time, and gives it back", async () => {
  const { act, ids, did, working, recorded } = world();
  working.add("t-item");
  expect(await act(OP, ids.item, "take")).toEqual({ ok: true, changed: true });
  expect(did).toEqual(["take over t-item", "flush t-item"]);
  expect([await act(OP, ids.item, "take"), await act({ person: "p_two" }, ids.item, "take")]).toEqual([{ ok: true, changed: false }, { ok: false, why: "taken", by: "p_op" }]);
  await act(OP, ids.item, "guide", "I am on it");
  expect([await act(OP, ids.item, "return"), await act(OP, ids.item, "return")]).toEqual([{ ok: true, changed: true }, { ok: true, changed: false }]);
  expect(did.slice(2)).toEqual(["guide t-item operator: I am on it", "released item"]);
  expect(recorded).toEqual(["p_op take", "p_op guide", "p_op return"]);
  expect(await act(OP, ids.hall, "take"), "in a room its people answer").toEqual({ ok: false, why: "room" });
});

it("guides the latest open session, signed as the operator or as the person's own words", async () => {
  const { act, ids, did, registry, recorded } = world();
  registry.openSession(ids.item, "t-item-2");
  await act(OP, ids.item, "guide", "  Check the address  ");
  await act(OP, ids.item, "guide", "There", "t-item");
  expect(did.pop(), "where they chose").toBe("guide t-item operator: There");
  expect(await act(OP, ids.item, "guide", "There", "t-ana"), "never in another line").toEqual({ ok: false, why: "no-session" });
  await act(ANA, ids.ana, "guide", "Go on");
  expect(did).toEqual(["guide t-item-2 operator: Check the address", "guide t-ana person: Go on"]);
  expect([await act(OP, ids.item, "guide", "  "), await act(OP, ids.hall, "guide", "Hi")]).toEqual([{ ok: false, why: "no-words" }, { ok: false, why: "room" }]);
  await act(OP, ids.item, "cancel");
  recorded.length = 0;
  expect(await act(OP, ids.item, "guide", "Hello?")).toEqual({ ok: false, why: "no-session" });
  expect(recorded, "what is refused is not told as done").toEqual([]);
});

it("pauses a room's line in the room itself", async () => {
  const { act, ids, did, holds } = world();
  expect([await act(OP, ids.hall, "pause"), await act(OP, ids.hall, "pause")]).toEqual([{ ok: true, changed: true }, { ok: true, changed: false }]);
  expect([holds.held(ids.hall), did]).toEqual(["paused", ["room true"]]);
  await act(OP, ids.hall, "resume");
  expect([holds.held(ids.hall), did]).toEqual([null, ["room true", "room false", "released hall"]]);
});

it("from a conversation of the line itself, reaches its other sessions and never the one that asks", async () => {
  const { act, ids, did, working, registry } = world(), here: Asker = { ...ANA, thread: "t-ana" };
  expect(await act(here, ids.ana, "guide", "Go on"), "nothing else works").toEqual({ ok: false, why: "no-session" });
  registry.openSession(ids.ana, "t-idle");
  registry.openSession(ids.ana, "t-busy");
  registry.openSession(ids.ana, "t-late");
  working.add("t-ana").add("t-busy");
  expect(await act(here, ids.ana, "guide", "Go on")).toEqual({ ok: true, changed: true });
  expect(await act(here, ids.ana, "guide", "You too", "t-idle")).toEqual({ ok: true, changed: true });
  expect(await act(here, ids.ana, "guide", "Me", "t-ana")).toEqual({ ok: false, why: "no-session" });
  expect(await act(here, ids.ana, "cancel")).toEqual({ ok: true, changed: true });
  expect(did).toEqual(["guide t-busy bot: Go on", "guide t-idle bot: You too", "stop t-busy"]);
  expect(await act(here, ids.ana, "pause"), "nobody could ask it to go on").toEqual({ ok: false, why: "here" });
});
