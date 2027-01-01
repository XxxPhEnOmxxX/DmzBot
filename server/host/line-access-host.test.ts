// Who a personal bot is of reads what it talks in groups and with people from outside (ADR 0034, as amended). The same on a
// real server is in ../work-lines-access.e2e.test.ts.
import { expect, it, vi } from "vitest";

import type { Line, LineOrigin } from "../work-lines/lines.ts";
import { createLineAccessHost, type LineAccessHostDeps } from "./line-access-host.ts";

const ANA = "p_ana", BO = "p_bo";
const line = (id: string, bot: string, origin: LineOrigin, source = "", ref: string | null = null): Line => ({ id, bot, origin, source, ref, label: null, createdAt: 1 });
const LINES = [
  line("crew", "hers", "group", "messenger:ch"), line("rui", "hers", "contact", "ch"), line("event", "hers", "group", "ch"), line("item", "hers", "item", "ch"), line("bo", "hers", "person", "", BO), line("hall", "hers", "room", "", "hall"),
  line("shared-crew", "orders", "group", "messenger:ch"), line("shared-rui", "orders", "contact", "ch"),
];

function world(messengers?: unknown) {
  let on = true, active = true;
  const bots: Record<string, object> = { hers: { id: "hers", name: "DmzBot", defaultBot: { person: ANA } }, orders: { id: "orders", name: "Orders" } }, recordUse = vi.fn();
  const deps = {
    on: () => on, lines: { registry: () => ({ line: (id: string) => LINES.find((one) => one.id === id) ?? null, sessionsOf: () => [] }) },
    places: { ofThread: () => null, linesOf: () => [], sessionsOf: () => [] }, store: { bot: (id: string) => bots[id] },
    operators: { isOperator: () => false, recordUse }, people: { byKey: (key: string) => ({ key, email: `${key}@example.test`, state: active ? "active" : "disabled" }) },
    visibleFor: () => ({ seesAudience: () => false, level: () => "edit" }), actions: { held: { holds: {} } }, messengers,
  } as unknown as LineAccessHostDeps;
  const { access } = createLineAccessHost(deps), reads = (person: string) => LINES.filter(({ id }) => access.reachLine({ person }, id, "read").ok).map(({ id }) => id);
  return { access, reads, recordUse, bots, turn: (to: { on?: boolean; active?: boolean }) => { on = to.on ?? on; active = to.active ?? active; } };
}

it("opens to who a personal bot is of its groups and its contacts, and to nobody else", () => {
  const { reads, recordUse } = world();
  expect(reads(ANA), "nor another person's talk, a room, an item, or a group that is another system's").toEqual(["crew", "rui"]);
  expect(recordUse.mock.calls.map(([bot, who, { id }, action]) => [bot, who, id, action])).toEqual([["hers", "person:p_ana", "crew", "read"], ["hers", "person:p_ana", "rui", "read"]]);
  expect(reads(BO)).toEqual([]);
});

it("only reads, and asks each time whose the bot is and whether they still come in", () => {
  const { access, reads, bots, turn } = world();
  for (const action of ["guide", "pause", "resume", "cancel", "take", "return", "demand"] as const) expect([action, access.reachLine({ person: ANA }, "crew", action).ok]).toEqual([action, false]);
  turn({ active: false });
  expect(reads(ANA)).toEqual([]);
  turn({ active: true, on: false });
  expect(reads(ANA)).toEqual([]);
  turn({ on: true });
  bots.hers = { id: "hers", name: "DmzBot", defaultBot: { person: BO } };
  expect([reads(ANA), reads(BO)]).toEqual([[], ["crew", "rui"]]);
  delete bots.hers;
  expect(reads(BO)).toEqual([]);
});

it("asks the messengers who else reads a line of theirs, as who answers for a channel that fell does, and only reads it, on record", () => {
  const asked = vi.fn((line: Line, key: string) => line.id === "event" && key === BO), { access, reads, recordUse, turn } = world({ readsDown: asked });
  expect(reads(BO)).toEqual(["event"]);
  expect(recordUse.mock.calls.map(([, who, { id }, action]) => [who, id, action])).toEqual([["person:p_bo", "event", "read"]]);
  expect(access.reachLine({ person: BO }, "event", "guide").ok).toBe(false);
  expect(access.reachLine({ person: BO, thread: "t" }, "event", "read").ok, "not from a turn").toBe(false);
  turn({ on: false });
  expect(reads(BO), "without the single line there is no line to reach").toEqual([]);
});
