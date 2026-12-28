import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";

import { createCoordinator, type CoordinatorHost } from "../coordinator.ts";
import { OUTSIDE_EVENT as OUTSIDE, type WorkOrigin } from "../peer-provenance.ts";
import type { RootLine } from "../../shared/demands.ts";
import { removeTempDir } from "../testing/cleanup.ts";
import type { LineOrigin } from "../work-lines/lines.ts";
import { createTurnLine } from "./turn-line.ts";

type Node = { rootId: string; threadId: string; origin?: WorkOrigin };

/** `lines`: the line of each conversation. `nodes`: what the coordinator keeps of each piece of work. */
const of = ({ lines = {}, nodes = {}, unread = false, gone = [], owed = {}, woken = [] }: { lines?: Record<string, LineOrigin>; nodes?: Record<string, Node>; unread?: boolean; gone?: string[]; owed?: Record<string, RootLine | null>; woken?: string[] }) => createTurnLine({
  subjectOf: (threadId) => (Object.hasOwn(lines, threadId) ? `line-${threadId}` : null),
  lines: { registry: () => (unread ? null : { line: (id: string) => { const origin = lines[id.slice("line-".length)]; return origin && { origin }; } }) as never },
  node: (id) => nodes[id],
  exists: (threadId) => !gone.includes(threadId),
  owed: (run) => owed[run],
  woken: (_threadId, generation) => woken.includes(generation),
});

it("is the line of the conversation, whatever work the turn does there", () => {
  for (const origin of ["item", "contact", "group"] as const) expect(of({ lines: { t: origin } })({ threadId: "t", generation: "g" })).toEqual({ id: "line-t", origin });
  expect(of({ lines: { t: "item" }, unread: true })({ threadId: "t", generation: "g" })).toEqual({ id: "line-t", origin: null });
});

it("is the line the work came from, however far it was handed on", () => {
  const nodes = { root: { rootId: "root", threadId: "t", origin: OUTSIDE }, room: { rootId: "root", threadId: "r", origin: OUTSIDE }, far: { rootId: "root", threadId: "f", origin: OUTSIDE } };
  const line = of({ lines: { t: "contact" }, nodes });
  expect(line({ threadId: "r", generation: "g", roomHandoffId: "room" })).toEqual({ id: "line-t", origin: "contact" });
  expect(line({ threadId: "f", generation: "g", roomHandoffId: "far" })).toEqual({ id: "line-t", origin: "contact" });
  expect(line({ threadId: "r", generation: "other" }), "another turn of the same room").toBeNull();
});

it("is closed when the conversation the work came from is gone, unless a person asked for it", () => {
  const nodes = (origin?: WorkOrigin) => ({ root: { rootId: "root", threadId: "t", ...(origin ? { origin } : {}) }, room: { rootId: "root", threadId: "r", ...(origin ? { origin } : {}) } });
  const turn = { threadId: "r", generation: "g", roomHandoffId: "room" };
  expect(of({ nodes: nodes(OUTSIDE), gone: ["t"] })(turn)).toEqual({ id: null, origin: null });
  expect(of({ nodes: { room: nodes(OUTSIDE).room } })(turn)).toEqual({ id: null, origin: null });
  expect(of({ nodes: nodes({ kind: "user", request: "Sort them" }), gone: ["t"] })(turn)).toBeNull();
  expect(of({ nodes: nodes(OUTSIDE) })(turn), "a routine's work").toBeNull();
});

it("is the line of what the server woke the bot for, and none for what a person asks in the same room", () => {
  const nodes = { woken: { rootId: "woken", threadId: "r", origin: OUTSIDE }, side: { rootId: "woken", threadId: "f", origin: OUTSIDE }, asked: { rootId: "asked", threadId: "r", origin: { kind: "user", request: "Tidy up" } as WorkOrigin } };
  const contact = { origin: "contact", id: "line-t" } as const;
  const line = of({ nodes, owed: { woken: contact, side: contact, asked: null } });
  expect(line({ threadId: "r", generation: "woken" })).toEqual(contact);
  expect(line({ threadId: "f", generation: "g", roomHandoffId: "side" })).toEqual(contact);
  expect(line({ threadId: "r", generation: "asked" })).toBeNull();
  expect(of({ nodes, owed: { woken: { origin: "contact", id: null } } })({ threadId: "r", generation: "woken" }), "one that does not say which").toEqual({ origin: "contact", id: null });
  for (const origin of ["person", "room"] as const) expect(of({ nodes, owed: { woken: { origin, id: "l" } } })({ threadId: "r", generation: "woken" }), origin).toBeNull();
});

it("is not known in a turn the server woke the bot for, once no demand says it any more", () => {
  const nodes = { woken: { rootId: "woken", threadId: "r" } }, turn = { threadId: "r", generation: "woken" };
  expect(of({ nodes, woken: ["woken"] })(turn)).toEqual({ id: null, origin: null });
  expect(of({ nodes, woken: ["woken"], owed: { woken: null } })(turn), "a person's own demand").toBeNull();
  expect(of({ nodes })(turn), "a routine's turn").toBeNull();
});

it("is the most closed of them where the work and the conversation are of two lines", () => {
  const nodes = { root: { rootId: "root", threadId: "t", origin: OUTSIDE }, far: { rootId: "root", threadId: "f", origin: OUTSIDE } }, turn = { threadId: "f", generation: "g", roomHandoffId: "far" };
  expect(of({ lines: { f: "item", t: "contact" }, nodes })(turn)).toEqual({ id: "line-t", origin: "contact" });
  expect(of({ lines: { f: "group", t: "item" }, nodes })(turn)).toEqual({ id: "line-f", origin: "group" });
  expect(of({ lines: { f: "item" }, nodes, owed: { far: { origin: "contact", id: null } } })(turn)).toEqual({ id: null, origin: "contact" });
});

it("still knows it once the server opens its records again", async () => {
  const dataDir = mkdtempSync(join(tmpdir(), "turn-line-"));
  const host: CoordinatorHost = {
    validate: () => undefined, busy: () => true, run: async () => ({ ok: true, text: "" }), report: () => {}, changed: () => {},
    names: () => ({ requester: "Sorter", assignee: "Packer" }), park: () => {}, levelOf: () => ({ level: "ask" }), leadOf: () => false,
  };
  const open = () => createCoordinator({ dataDir, host, log: () => {} });
  try {
    const before = open(), from = { botId: "sorter", threadId: "t" };
    before.beginTurn({ id: "root", address: from, brief: "An event came", level: "ask", origin: OUTSIDE });
    const { node } = before.enqueue(from, "root", undefined, { botId: "packer", groupId: "yard", threadId: "r" }, "Sort them");
    before.close();
    const after = open();
    const line = createTurnLine({
      subjectOf: (threadId) => (threadId === "t" ? "line-t" : null), lines: { registry: () => ({ line: () => ({ origin: "contact" }) }) as never },
      node: (id) => after.node(id), exists: () => true, owed: () => undefined, woken: () => false,
    });
    expect(line({ threadId: "r", generation: "g", roomHandoffId: node.id })).toEqual({ id: "line-t", origin: "contact" });
    after.close();
  } finally { await removeTempDir(dataDir); }
});
