import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import type { CoordinatorHost, HandoffView, HostTurnResult } from "../coordinator.ts";
import { openDemandLifecycle } from "../demands/lifecycle.ts";
import { RuntimeCoordinator } from "../runtime-coordinator.ts";
import { removeTempDir } from "../testing/cleanup.ts";

const SECRET = "heliotrope-4417", GONE = "deleted-chat", WORK = "builder-work", chief = { botId: "chief", threadId: GONE }, builder = { botId: "builder", threadId: WORK };
const flush = () => new Promise<void>((resolve) => { setImmediate(resolve); });
let dir = "", at = 1_800_000_000_000, open: RuntimeCoordinator[] = [];
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "dmz-forget-")); at = 1_800_000_000_000; });
afterEach(() => { for (const one of open.splice(0)) one.close(); removeTempDir(dir); });

function server(isBusy: (threadId: string) => boolean = () => false) {
  const held = new Map<string, (result: HostTurnResult) => void>(), runs: HandoffView[] = [], told: string[] = [];
  const host: CoordinatorHost = {
    validate: () => undefined, busy: (threadId: string) => isBusy(threadId), park: () => {}, report: () => {}, changed: () => {}, levelOf: () => ({ level: "ask" }), leadOf: () => false,
    names: (node, parent) => ({ requester: parent?.botId ?? "Marina", assignee: node.botId, person: "Marina" }),
    run: (node, _resumed, signal, { text }) => {
      runs.push(node); told.push(text);
      return new Promise((resolve) => { held.set(node.id, resolve); signal.addEventListener("abort", () => { resolve({ ok: false, text: "stopped" }); }, { once: true }); });
    },
  };
  const coordinator = new RuntimeCoordinator({ dataDir: dir, host, now: () => at, log: () => {}, demands: (runtime) => openDemandLifecycle(runtime, {
    now: () => at, lineOf: ({ bot }: { bot: string }) => ({ id: `line-${bot}`, label: "", session: false }), rootLine: () => null, who: () => null, log: () => {}, words: { writing: () => false, pending: () => false }, sessionDone: () => {},
  } as unknown as Parameters<typeof openDemandLifecycle>[1]) });
  open.push(coordinator);
  const settle = async (id: string, result: HostTurnResult) => { held.get(id)!(result); await flush(); coordinator.tick(); };
  return { coordinator, runs, told, settle };
}
type Server = ReturnType<typeof server>;

/** Where the file still says it, in its rows; and in its bytes, with the journal's. */
function left(text: string): string[] {
  const db = new DatabaseSync(join(dir, "runtime.db"), { readOnly: true });
  try {
    const tables = (db.prepare("SELECT name FROM sqlite_schema WHERE type = 'table'").all() as { name: string }[]).map(({ name }) => name);
    const rows = tables.flatMap((table) => (db.prepare(`SELECT * FROM "${table}"`).all() as Record<string, unknown>[])
      .flatMap((row) => Object.entries(row).filter(([, value]) => String(value).includes(text)).map(([column]) => `${table}.${column}`)));
    const bytes = ["runtime.db", "runtime.db-wal"].filter((name) => { try { return readFileSync(join(dir, name)).includes(text); } catch { return false; } });
    return [...new Set([...rows, ...bytes])];
  } finally { db.close(); }
}
/** What the other bot has open lives in its own conversation: its title, made of what was asked, stays as long as that one. */
function nothing(one: Server): string[] {
  const db = new DatabaseSync(join(dir, "runtime.db"), { readOnly: true });
  const titles = (db.prepare("SELECT json FROM demands").all() as { json: string }[]).map(({ json }) => JSON.parse(json) as Record<string, unknown>);
  db.close();
  const said = titles.flatMap((demand) => Object.keys(demand).filter((key) => key !== "title" && JSON.stringify(demand[key]).includes(SECRET)).map((key) => `demand ${key}`));
  const rows = left(SECRET).filter((place) => place !== "demands.json" && !place.startsWith("runtime.db"));
  one.coordinator.forgetThreads([WORK]);
  return [...said, ...rows, ...left(GONE), ...left(SECRET)];
}

/** The conversation asks the builder, and its own turn ends. */
function handed(server: Server, reply: "resume" | "none", root = "turn-1"): string {
  server.coordinator.beginTurn({ id: root, address: chief, brief: `Where is ${SECRET}?`, level: "ask", origin: { kind: "user", request: `Where is ${SECRET}?` } });
  const { node } = server.coordinator.enqueue(chief, root, undefined, builder, `Check ${SECRET}`, { rework: false, reply } as never);
  server.coordinator.endTurn(root, { ok: true, text: `Asked about ${SECRET}` });
  return node.id;
}

it("forgets a conversation that asked nobody", () => {
  const one = server();
  one.coordinator.beginTurn({ id: "turn-1", address: chief, brief: SECRET, level: "ask", origin: { kind: "user", request: SECRET } });
  one.coordinator.endTurn("turn-1", { ok: true, text: SECRET });
  expect(left(SECRET)).not.toEqual([]);
  expect(one.coordinator.forgetThreads([GONE])).toEqual([]);
  expect(nothing(one)).toEqual([]);
});

it.each(["running", "queued"])("stops the work it waits for, %s, and says whose it stopped", (state) => {
  const one = server(), id = handed(one, "resume");
  if (state === "running") one.coordinator.tick();
  expect(one.coordinator.forgetThreads([GONE])).toEqual(state === "running" ? [builder] : []);
  expect(one.coordinator.node(id)).toBeUndefined();
  expect(nothing(one)).toEqual([]);
});

it("cancels what is still in line in a room's conversation", () => {
  const one = server(), room = { ...builder, groupId: "g1", threadId: GONE };
  one.coordinator.beginTurn({ id: "turn-1", address: { botId: "chief", threadId: "other" }, brief: "Go", level: "ask", origin: { kind: "user", request: "Go" } });
  const { node } = one.coordinator.enqueue({ botId: "chief", threadId: "other" }, "turn-1", undefined, room, SECRET, { rework: false });
  one.coordinator.forgetThreads([GONE]);
  one.coordinator.tick();
  expect([one.runs, one.coordinator.node(node.id)?.status]).toEqual([[], "cancelled"]);
  expect(left(GONE), "who asked is still at it, and hears of it").toEqual([]);
  one.coordinator.endTurn("turn-1", { ok: false, text: "" });
  one.coordinator.stopAwaitingDirect("other");
  one.coordinator.tick();
  expect(one.coordinator.node(node.id)).toBeUndefined();
  expect(nothing(one)).toEqual([]);
});

const ENDS: Record<string, (one: Server, id: string) => unknown> = {
  "is done": (one, id) => one.settle(id, { ok: true, text: `Found ${SECRET}` }),
  "fails": (one, id) => one.settle(id, { ok: false, text: `No ${SECRET}` }),
  "is cancelled": async (one, id) => { one.coordinator.stopHandoff(id); await flush(); one.coordinator.tick(); },
};
it.each(Object.entries(ENDS))("lets work that owes it no answer go on, and forgets that too once it %s", async (_how, ends) => {
  const one = server(), id = handed(one, "none");
  one.coordinator.tick();
  expect(one.coordinator.forgetThreads([GONE])).toEqual([]);
  expect(one.coordinator.node(id)?.status).toBe("running");
  expect(left(GONE), "of the conversation itself nothing is left").toEqual([]);
  const db = new DatabaseSync(join(dir, "runtime.db"), { readOnly: true });
  const kept = (db.prepare("SELECT json FROM assignments").all() as { json: string }[]).map(({ json }) => JSON.parse(json) as Record<string, unknown>).filter((row) => JSON.stringify(row).includes(SECRET));
  db.close();
  expect(kept.map((row) => [row.id, Object.keys(row).filter((key) => JSON.stringify(row[key]).includes(SECRET))]), "only what was asked of the other bot").toEqual([[id, ["brief"]]]);
  await ends(one, id);
  one.coordinator.tick();
  expect(one.coordinator.node(id)).toBeUndefined();
  expect(nothing(one)).toEqual([]);
});

it.each(["again", "never"])("forgets it after a restart in the middle, whether the work runs %s", async (runs) => {
  const before = server(), id = handed(before, "none");
  before.coordinator.tick();
  before.coordinator.forgetThreads([GONE]);
  before.coordinator.close();
  const after = server();
  after.coordinator.tick();
  if (runs === "again") { await vi.waitFor(() => { after.coordinator.tick(); expect(after.runs.map((node) => node.id)).toEqual([id]); }); await after.settle(id, { ok: true, text: SECRET }); }
  else { after.coordinator.stopHandoff(id); await flush(); }
  after.coordinator.tick();
  expect(nothing(after)).toEqual([]);
});

it("forgets at the start what ended just before the server died", async () => {
  const before = server(), id = handed(before, "none");
  before.coordinator.tick();
  before.coordinator.forgetThreads([GONE]);
  before.coordinator.stopHandoff(id);
  before.coordinator.close();
  expect(left(SECRET)).not.toEqual([]);
  const after = server();
  after.coordinator.tick();
  expect(nothing(after)).toEqual([]);
});

it("keeps every record when it cannot forget them all", () => {
  const one = server();
  handed(one, "none");
  const db = new DatabaseSync(join(dir, "runtime.db"));
  db.exec("CREATE TRIGGER no BEFORE DELETE ON assignments BEGIN SELECT RAISE(ABORT, 'disk'); END");
  one.coordinator.beginTurn({ id: "turn-2", address: chief, brief: SECRET, level: "ask", origin: { kind: "user", request: SECRET } });
  one.coordinator.endTurn("turn-2", { ok: true, text: "" });
  expect(() => one.coordinator.forgetThreads([GONE])).toThrow("disk");
  expect(left(GONE)).toContain("assignments.json");
  db.exec("DROP TRIGGER no");
  db.close();
  one.coordinator.forgetThreads([GONE]);
  expect(left(GONE)).toEqual([]);
});

const asker = { botId: "chief", threadId: "asker" };
/** Someone else's conversation asks for work, and waits; `more`, of another bot as well. */
function asked(one: Server, more = false): string {
  one.coordinator.beginTurn({ id: "turn-1", address: asker, brief: "Go", level: "ask", origin: { kind: "user", request: "Go" } });
  const { node } = one.coordinator.enqueue(asker, "turn-1", undefined, builder, SECRET, { rework: false, reply: "resume" } as never);
  if (more) one.coordinator.enqueue(asker, "turn-1", undefined, { botId: "other", threadId: "other-work" }, "Look too", { rework: false, reply: "resume" } as never);
  return node.id;
}
const ends = (one: Server) => { one.coordinator.endTurn("turn-1", { ok: true, text: "Asked" }); };
const rows = (text: string) => left(text).filter((place) => !place.startsWith("runtime.db"));

it.each(["waits", "is still in its own turn", "waits, with someone else's turn in its conversation"])("tells who asked that the conversation doing the work was deleted, when it %s", async (how) => {
  let taken = false;
  const one = server((thread) => taken && thread === "asker");
  asked(one);
  if (how !== "is still in its own turn") ends(one);
  one.coordinator.tick();
  taken = how.includes("someone else");
  one.coordinator.forgetThreads([WORK]);
  if (how === "is still in its own turn") ends(one);
  if (taken) expect(rows(WORK), "of which conversation is not kept").toEqual([]);
  taken = false;
  await flush();
  one.coordinator.tick();
  const again = one.runs.filter((run) => run.threadId === "asker");
  expect(again.map((run) => run.id)).toEqual(["turn-1"]);
  expect(one.told.at(-1)).toMatch(/was deleted/);
  await one.settle("turn-1", { ok: true, text: "Then I did it myself" });
  one.coordinator.tick();
  expect(rows(SECRET).filter((place) => !place.startsWith("demand")), "and it goes with the request it was for").toEqual([]);
});

it("tells who asked for no answer nothing, and lets go of it when they end", async () => {
  const one = server();
  one.coordinator.beginTurn({ id: "turn-1", address: asker, brief: "Go", level: "ask", origin: { kind: "user", request: "Go" } });
  const { node } = one.coordinator.enqueue(asker, "turn-1", undefined, builder, SECRET, { rework: false, reply: "none" } as never);
  one.coordinator.forgetThreads([WORK]);
  expect(one.coordinator.node(node.id)?.status).toBe("cancelled");
  ends(one);
  await flush();
  one.coordinator.tick();
  expect([one.runs, one.coordinator.node(node.id)]).toEqual([[], undefined]);
});

it("keeps nothing of an answer already given, for who still waits for others", async () => {
  const one = server(), id = asked(one, true);
  ends(one);
  one.coordinator.tick();
  await one.settle(id, { ok: true, text: "It is in the blue box" });
  one.coordinator.forgetThreads([WORK]);
  expect([...left("blue box"), ...rows(WORK)]).toEqual([]);
  expect(one.runs.filter((run) => run.threadId === "asker"), "the other still works").toEqual([]);
  one.coordinator.forgetThreads(["other-work"]);
  await flush();
  one.coordinator.tick();
  expect(one.runs.filter((run) => run.threadId === "asker").map((run) => run.id)).toEqual(["turn-1"]);
});

it("lets go of it when the conversation of who asked is deleted as well", () => {
  const one = server((thread) => thread === "asker");
  asked(one);
  ends(one);
  one.coordinator.forgetThreads([WORK]);
  expect(rows(SECRET), "it waits its turn").toContain("assignments.json");
  one.coordinator.forgetThreads(["asker"]);
  expect([...left(SECRET), ...left(WORK), ...left("asker")]).toEqual([]);
});

it("lets go of it at the start, when who waited is no longer there", () => {
  const before = server((thread) => thread === "asker"), id = asked(before);
  ends(before);
  before.coordinator.forgetThreads([WORK]);
  expect(before.coordinator.node(id)?.status).toBe("cancelled");
  before.coordinator.close();
  const db = new DatabaseSync(join(dir, "runtime.db"));
  db.exec("DELETE FROM assignments WHERE id = 'turn-1'");
  db.close();
  const after = server();
  after.coordinator.tick();
  expect(after.coordinator.node(id)).toBeUndefined();
  expect(rows(SECRET).filter((place) => !place.startsWith("demand"))).toEqual([]);
});
