import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it } from "vitest";

import { DEMAND_LIMITS, type DemandEventInput, type DemandPatch, type NewDemand } from "../../shared/demands.ts";
import { openRuntimeStore, type RuntimeStore } from "../runtime/store.ts";
import type { Assignment } from "../runtime/types.ts";
import { removeTempDir } from "../testing/cleanup.ts";
import { checkDemands } from "./invariants.ts";
import { DemandConflictError, openDemands, type DemandStore } from "./store.ts";

const DAY = 24 * 60 * 60_000;
const NOW = 1_000 * DAY;

const runtimes: RuntimeStore[] = [];
const dirs: string[] = [];
const openRuntime = (path = ":memory:"): RuntimeStore => {
  const runtime = openRuntimeStore(path);
  runtimes.push(runtime);
  return runtime;
};
const file = (): string => {
  const dir = mkdtempSync(join(tmpdir(), "dmz-demands-"));
  dirs.push(dir);
  return join(dir, "runtime.db");
};
const checked: DemandStore[] = [];
const open = (runtime = openRuntime()): DemandStore => {
  const store = openDemands(runtime);
  checked.push(store);
  return store;
};
afterEach(() => {
  const problems = checked.splice(0).flatMap(store => checkDemands(store));
  for (const runtime of runtimes.splice(0)) runtime.close();
  for (const dir of dirs.splice(0)) removeTempDir(dir);
  expect(problems).toEqual([]);
});

const asked = (patch: Partial<NewDemand> = {}): NewDemand => ({
  line: "line-order-1", owner: "clerk", unit: null, requester: { kind: "person", ref: "ana" },
  origin: { kind: "person", source: "chat", ref: "thread-1" }, owes: "bot", person: null,
  title: "Send the July order", need: "The supplier's price", label: "order", status: "active", reason: null,
  urgent: false, dueAt: null, nextCheckAt: NOW + DAY, asked: 0, askedAt: null, idleWakes: 0,
  quote: "please send the July order", evidence: "", ...patch,
});
const opened = (at = NOW): DemandEventInput => ({ kind: "opened", at, by: { kind: "person", ref: "ana" } });
const by = (kind: DemandEventInput["kind"], at = NOW + 1): DemandEventInput => ({ kind, at, by: { kind: "server" } });
const CLOSED: DemandPatch = { status: "done", evidence: "Order 88 sent", nextCheckAt: null };

function assignment(id: string): Assignment {
  return {
    id, rootId: id, depth: 0, origin: { kind: "person", source: "chat" }, requester: { kind: "person", threadId: "thread-1" },
    assignee: { botId: "clerk", destination: { kind: "standing_thread", threadId: "thread-1" } },
    mode: "work", reply: "resume", brief: "Send it", status: "queued", level: "ask", levelSource: "own",
    executions: 0, restarts: 0, createdAt: NOW, lastActivityAt: NOW, result: "", rework: false, version: 1,
  };
}

describe("demand store: writing", () => {
  it("reads back what it wrote, with a short id of its own and its first history row", () => {
    const store = open();
    const demand = store.insert(asked(), opened());
    expect(demand).toEqual({ ...asked(), id: demand.id, version: 1, createdAt: NOW, updatedAt: NOW, closedAt: null });
    expect(demand.id).toMatch(/^d[a-z2-9]{8}$/);
    expect(store.get(demand.id)).toEqual(demand);
    expect(store.get("dmissing22")).toBeUndefined();
    expect(store.events(demand.id)).toEqual([
      { demand: demand.id, version: 1, kind: "opened", at: NOW, by: { kind: "person", ref: "ana" }, status: "active", owes: "bot" }]);
  });

  it("writes a change and its history row together, and undoes the first when the second fails", () => {
    const runtime = openRuntime();
    const store = open(runtime);
    const demand = store.insert(asked(), opened());
    runtime.db.exec("CREATE TEMP TRIGGER refuse_history BEFORE INSERT ON demand_events BEGIN SELECT RAISE(ABORT, 'history refused'); END");
    expect(() => store.update(demand.id, 1, { need: "Nothing" }, by("updated"))).toThrow(/history refused/);
    expect(() => store.insert(asked({ title: "Another" }), opened())).toThrow(/history refused/);
    runtime.db.exec("DROP TRIGGER refuse_history");
    expect(store.get(demand.id)).toEqual(demand);
    expect(store.list({}).map(d => d.id)).toEqual([demand.id]);
  });

  it("joins the transaction of the execution it belongs to", () => {
    const runtime = openRuntime();
    const store = open(runtime);
    expect(() => runtime.transaction(() => {
      runtime.insert(assignment("run-1"), { kind: "enqueued" });
      store.addRun(store.insert(asked(), opened()).id, "run-1", "thread-1");
      throw new Error("the turn could not start");
    })).toThrow("the turn could not start");
    expect(runtime.all()).toEqual([]);
    expect(store.list({})).toEqual([]);
    expect(store.demandsOfRun("run-1")).toEqual([]);
  });

  it("refuses a change made on an old version, and one to a demand that is not there", () => {
    const store = open();
    const demand = store.insert(asked(), opened());
    const second = store.update(demand.id, 1, { urgent: true }, by("updated"));
    expect(second).toEqual({ ...demand, urgent: true, version: 2, updatedAt: NOW + 1 });
    expect(() => store.update(demand.id, 1, { urgent: false }, by("updated", NOW + 2))).toThrow(DemandConflictError);
    expect(() => store.update("dmissing22", 1, {}, by("updated"))).toThrow(/does not exist/);
    expect(store.get(demand.id)).toEqual(second);
    expect(store.events(demand.id).map(e => [e.version, e.kind])).toEqual([[1, "opened"], [2, "updated"]]);
  });

  it("keeps the line its work came from, whatever changes and through a restart", () => {
    const path = file(), rootLine = { origin: "contact", id: "line-c" } as const;
    const first = openRuntimeStore(path), demand = openDemands(first).insert(asked({ rootLine }), opened());
    openDemands(first).update(demand.id, 1, { need: "A date", rootLine: null } as DemandPatch, by("updated"));
    first.close();
    expect(open(openRuntime(path)).get(demand.id)).toMatchObject({ need: "A date", rootLine });
  });

  it("stamps the close and the reopen itself", () => {
    const store = open();
    const demand = store.insert(asked(), opened());
    const closed = store.update(demand.id, 1, CLOSED, by("closed", NOW + 5));
    expect(closed.closedAt).toBe(NOW + 5);
    const again = store.update(demand.id, 2, { status: "active", nextCheckAt: NOW + DAY }, by("reopened", NOW + 9));
    expect(again.closedAt).toBeNull();
    expect(store.events(demand.id).map(e => e.status)).toEqual(["active", "done", "active"]);
  });
});

describe("demand store: what it refuses", () => {
  const refused: [string, Partial<NewDemand>, RegExp][] = [
    ["an open demand with no check date", { nextCheckAt: null }, /check date/],
    ["an unassigned demand with no check date", { status: "unassigned", owner: null, line: null, unit: "sales", nextCheckAt: null }, /check date/],
    ["a demand waiting for authorization with no check date",
      { status: "authorization", owes: "person", person: "ana", nextCheckAt: null }, /check date/],
    ["a stalled demand that would still be checked", { status: "stalled", reason: "no-answer" }, /check date/],
    ["a stalled demand with no reason", { status: "stalled", nextCheckAt: null }, /reason/],
    ["a closed demand that would still be checked", { status: "done" }, /check date/],
    ["a demand a person owes, without the person", { status: "waiting", owes: "person" }, /owes/],
    ["an active demand the bot does not owe", { owes: "outside" }, /active/],
    ["an active demand with no owner", { owner: null }, /owner/],
    ["an owned demand with no line", { line: null }, /line/],
    ["an unassigned demand of no group", { status: "unassigned", owner: null, line: null }, /group/],
    ["an unassigned demand that has an owner", { status: "unassigned", unit: "sales" }, /owner/],
    ["a title past its limit", { title: "x".repeat(DEMAND_LIMITS.title + 1) }, /title/],
    ["an empty title", { title: "  " }, /title/],
    ["what is missing past its limit", { need: "x".repeat(DEMAND_LIMITS.need + 1) }, /need/],
    ["a quote past its limit", { quote: "x".repeat(DEMAND_LIMITS.quote + 1) }, /quote/],
    ["evidence past its limit", { evidence: "x".repeat(DEMAND_LIMITS.evidence + 1) }, /evidence/],
  ];
  it.each(refused)("refuses %s", (_name, patch, reason) => {
    const store = open();
    expect(() => store.insert(asked(patch), opened())).toThrow(reason);
    expect(store.list({})).toEqual([]);
  });

  it("refuses the same on a change, and keeps what was there", () => {
    const store = open();
    const demand = store.insert(asked(), opened());
    expect(() => store.update(demand.id, 1, { nextCheckAt: null }, by("updated"))).toThrow(/check date/);
    expect(store.get(demand.id)).toEqual(demand);
    expect(store.events(demand.id)).toHaveLength(1);
  });

  it("refuses a history row that carries a title or any text", () => {
    const store = open();
    const demand = store.insert(asked(), opened());
    const withTitle = { ...by("updated"), title: "Send the July order" } as DemandEventInput;
    const withText = { ...by("updated"), by: { kind: "bot", ref: "the supplier said no" } } as DemandEventInput;
    expect(() => store.update(demand.id, 1, { urgent: true }, withTitle)).toThrow(/title/);
    expect(() => store.update(demand.id, 1, { urgent: true }, withText)).toThrow(/ref/);
    expect(store.get(demand.id)).toEqual(demand);
  });

  it("refuses to read a row another build wrote", () => {
    const runtime = openRuntime();
    const store = openDemands(runtime);
    const demand = store.insert(asked(), opened());
    runtime.db.prepare("UPDATE demands SET json = json_set(json, '$.status', 'frozen') WHERE id = ?").run(demand.id);
    expect(() => store.get(demand.id)).toThrow(/does not match the record schema/);
  });
});

describe("demand store: lists, links and runs", () => {
  it("filters by who is involved, and orders by urgency, due date and arrival", () => {
    const store = open();
    const plain = store.insert(asked({ title: "plain" }), opened(NOW));
    const due = store.insert(asked({ title: "due", dueAt: NOW + 3 * DAY }), opened(NOW + 1));
    const urgent = store.insert(asked({ title: "urgent", urgent: true, line: "line-order-2" }), opened(NOW + 2));
    const batch = store.insert(asked({ title: "batch", owner: "loader", line: "line-batch", requester: { kind: "routine", ref: "nightly" },
      status: "waiting", owes: "person", person: "ana", nextCheckAt: NOW + 1 }), opened(NOW + 3));
    const pool = store.insert(asked({ title: "pool", owner: null, line: null, unit: "sales", status: "unassigned",
      requester: { kind: "bot", ref: "clerk" } }), opened(NOW + 4));
    store.update(plain.id, 1, CLOSED, by("closed", NOW + 5));
    const stalled = store.insert(asked({ title: "stalled", owner: "loader", status: "stalled", reason: "limit", nextCheckAt: null,
      requester: { kind: "person", ref: "bia" } }), opened(NOW + 6));
    const ids = (filter: Parameters<DemandStore["list"]>[0], page?: { limit: number; offset?: number }) => store.list(filter, page).map(d => d.id);
    expect(ids({})).toEqual([urgent.id, due.id, plain.id, batch.id, pool.id, stalled.id]);
    expect(ids({ open: true })).toEqual([urgent.id, due.id, batch.id, pool.id, stalled.id]);
    expect(ids({ open: false })).toEqual([plain.id]);
    expect(ids({ open: true, owner: "clerk" })).toEqual([urgent.id, due.id]);
    expect(ids({ line: "line-order-2" })).toEqual([urgent.id]);
    expect(ids({ unit: "sales" })).toEqual([pool.id]);
    expect(ids({ person: "ana" })).toEqual([urgent.id, due.id, plain.id, batch.id]);
    expect(ids({ person: "clerk" })).toEqual([]);
    expect(ids({ checkBy: NOW + DAY })).toEqual([batch.id, due.id, urgent.id, pool.id]);
    expect(ids({}, { limit: 2 })).toEqual([urgent.id, due.id]);
    expect(ids({}, { limit: 2, offset: 2 })).toEqual([plain.id, batch.id]);
  });

  it("links once, in the history, and shows a link from both ends", () => {
    const store = open();
    const whole = store.insert(asked({ title: "whole" }), opened());
    const part = store.insert(asked({ title: "part" }), opened());
    store.link(part.id, whole.id, "part", by("linked"));
    store.link(part.id, whole.id, "part", by("linked", NOW + 2));
    const link = { from: part.id, to: whole.id, kind: "part" };
    expect(store.linksOf(part.id)).toEqual([link]);
    expect(store.linksOf(whole.id)).toEqual([link]);
    expect(store.events(part.id).map(e => [e.kind, e.other])).toEqual([["opened", undefined], ["linked", whole.id]]);
    expect(store.get(part.id)?.version).toBe(1);
    expect(() => store.link(part.id, part.id, "related", by("linked"))).toThrow(/itself/);
    expect(() => store.link(part.id, "dmissing22", "part", by("linked"))).toThrow(/does not exist/);
  });

  it("keeps which demands an execution worked on", () => {
    const store = open();
    const one = store.insert(asked(), opened());
    const two = store.insert(asked(), opened(NOW + 1));
    for (const demand of [one, two, one]) store.addRun(demand.id, "run-1", "thread-1");
    store.addRun(one.id, "run-2", "thread-1");
    expect(store.demandsOfRun("run-1").map(d => d.id)).toEqual([one.id, two.id]);
    expect(store.demandsOfRun("run-2").map(d => d.id)).toEqual([one.id]);
    expect(() => store.addRun("dmissing22", "run-1", "thread-1")).toThrow(/does not exist/);
  });
  it("keeps which executions the server woke the bot for, and forgets them with the demand", () => {
    const store = open(), one = store.insert(asked(), opened());
    store.addRun(one.id, "run-1", "t-1"); store.addRun(one.id, "run-2", "t-1", true);
    expect(["run-1", "run-2", "none"].map((run) => store.woke(run))).toEqual([false, true, false]);
    store.forgetThread("t-1");
    expect(store.woke("run-2")).toBe(false);
  });
});

describe("the conversations of a demand", () => {
  it("are found by it, the newest demand first, and take it with them when the last one goes", () => {
    const store = open();
    const [one, two, done] = [NOW, NOW + 1, NOW + 2].map(at => store.insert(asked(), opened(at)));
    store.addRun(one!.id, "run-1", "thread-1"); store.addRun(one!.id, "run-2", "thread-2");
    store.addRun(two!.id, "run-3", "thread-1"); store.addRun(done!.id, "run-4", "thread-1");
    store.update(done!.id, 1, CLOSED, by("closed", NOW + 3));
    expect(store.openIn("thread-1").map(d => d.id)).toEqual([two!.id, one!.id]);
    expect(store.runsOf(one!.id)).toEqual(["run-1", "run-2"]);
    expect(store.threadsOf(one!.id)).toEqual(["thread-2", "thread-1"]);
    expect(store.forgetThread("thread-1")).toBe(2);
    expect(store.list({}).map(d => d.id)).toEqual([one!.id]);
    expect(store.runsOf(one!.id)).toEqual(["run-2"]);
    expect(store.forgetThread("thread-2")).toBe(1);
  });
});

it("says what is owed in a conversation or its line, and when the last of it closed", () => {
  const store = open(), at = { line: "line-order-1", thread: "t1" }, elsewhere = { line: "other", thread: "t1" };
  expect([store.openFor(at), store.lastClosedFor(at)]).toEqual([false, 0]);
  const one = store.insert(asked(), opened());
  expect([store.openFor(at), store.openFor(elsewhere)]).toEqual([true, false]);
  store.addRun(one.id, "run-1", "t1");
  expect(store.openFor(elsewhere)).toBe(true);
  const stalled = store.update(one.id, 1, { status: "stalled", reason: "failure", nextCheckAt: null }, by("updated"));
  expect(store.openFor(at), "one on the boards for someone is owed").toBe(true);
  store.update(one.id, stalled.version, CLOSED, by("closed", NOW + 9));
  expect([store.openFor(at), store.lastClosedFor(at), store.lastClosedFor(elsewhere), store.lastClosedFor({ line: "x", thread: "y" })]).toEqual([false, NOW + 9, NOW + 9, 0]);
});

describe("demand store: what leaves", () => {
  const leftovers = (runtime: RuntimeStore, id: string): number => ["demand_events WHERE demand_id = ?1", "demand_runs WHERE demand_id = ?1", "demand_undo WHERE demand_id = ?1", "demand_heard WHERE demand_id = ?1",
    "demand_links WHERE from_id = ?1 OR to_id = ?1"].reduce((sum, from) =>
    sum + Number((runtime.db.prepare(`SELECT count(*) AS n FROM ${from}`).get(id) as { n: number }).n), 0);

  it("prunes only what closed before the date, with its history, links and runs", () => {
    const runtime = openRuntime();
    const store = open(runtime);
    const [old, recent, active, stalled] = [asked(), asked(), asked(), asked({ status: "stalled", reason: "failure", nextCheckAt: null })]
      .map(demand => store.insert(demand, opened(NOW - 400 * DAY)));
    store.update(old!.id, 1, CLOSED, by("closed", NOW - 31 * DAY));
    store.update(recent!.id, 1, CLOSED, by("closed", NOW - 30 * DAY));
    store.link(active!.id, old!.id, "depends", by("linked"));
    store.addRun(old!.id, "run-1", "thread-1");
    store.keepUndo(old!.id, { version: 2, by: { kind: "server" }, before: old! });
    store.addHeard(old!.id, "thread-2");
    expect(store.prune(NOW - 30 * DAY)).toBe(1);
    expect(store.list({}).map(d => d.id)).toEqual([recent!.id, active!.id, stalled!.id]);
    expect(leftovers(runtime, old!.id)).toBe(0);
    expect(store.linksOf(active!.id)).toEqual([]);
    expect(store.prune(NOW - 30 * DAY)).toBe(0);
  });

  it("keeps that a deleted conversation wrote in a demand, and nothing that says which", () => {
    const runtime = openRuntime(), store = open(runtime), one = store.insert(asked(), opened());
    for (const thread of ["thread-1", "thread-2", "thread-3"]) store.addHeard(one.id, thread);
    store.forgetThread("thread-1"); store.forgetThread("thread-2");
    expect(store.heardIn(one.id)).toEqual(["", "thread-3"]);
  });

  it("forgets a line's demands and a bot's, and no other", () => {
    const runtime = openRuntime();
    const store = open(runtime);
    const [line, sameBot, otherBot] = [asked(), asked({ line: "line-order-2" }), asked({ owner: "loader", line: "line-batch",
      requester: { kind: "bot", ref: "clerk" } })].map(demand => store.insert(demand, opened()));
    store.addRun(line!.id, "run-1", "thread-1");
    store.link(line!.id, otherBot!.id, "part", by("linked"));
    expect(store.forgetLine("line-order-1")).toBe(1);
    expect(leftovers(runtime, line!.id)).toBe(0);
    expect(store.list({}).map(d => d.id)).toEqual([sameBot!.id, otherBot!.id]);
    expect(store.forgetBot("clerk")).toBe(1);
    expect(store.list({}).map(d => d.id)).toEqual([otherBot!.id]);
  });
});

describe("demand store: the file it shares", () => {
  it("adds its tables to a runtime.db that has none and keeps the executions", () => {
    const path = file();
    const before = openRuntimeStore(path);
    before.insert(assignment("run-1"), { kind: "enqueued", at: NOW });
    before.close();
    const runtime = openRuntime(path);
    const demand = open(runtime).insert(asked(), opened());
    expect(runtime.get("run-1")).toEqual(assignment("run-1"));
    expect(runtime.events("run-1")).toHaveLength(1);
    expect(openDemands(runtime).get(demand.id)).toEqual(demand);
  });

  it("leaves a file the lifecycle opens and prunes without knowing the demands", () => {
    const path = file();
    const first = openRuntimeStore(path);
    first.insert({ ...assignment("run-1"), status: "completed", outcome: "done", finishedAt: NOW }, { kind: "enqueued", at: NOW });
    const store = openDemands(first);
    const demand = store.insert(asked(), opened());
    store.addRun(demand.id, "run-1", "thread-1");
    first.close();
    const alone = openRuntimeStore(path);
    expect(alone.prune(NOW + 1)).toBe(1);
    alone.insert(assignment("run-2"), { kind: "enqueued", at: NOW });
    alone.close();
    const raw = new DatabaseSync(path);
    expect(raw.prepare("SELECT count(*) AS n FROM demands").get()).toEqual({ n: 1 });
    raw.close();
    expect(open(openRuntime(path)).demandsOfRun("run-1").map(d => d.id)).toEqual([demand.id]);
  });
});

describe("a deleted conversation", () => {
  it("takes its own, and leaves of the others neither its id, the words they came from nor what could be undone", () => {
    const store = open(), run = (id: string, thread: string) => ({ id, thread });
    const own = store.insert(asked(), opened());
    store.addRun(own.id, "r1", "thread-1");
    const shared = store.insert(asked({ origin: { kind: "person", source: "chat", ref: "thread-1", quote: "please send the July order" }, run: run("r2", "thread-1") }), opened());
    store.addRun(shared.id, "r2", "thread-1");
    store.addRun(shared.id, "r3", "thread-2");
    store.keepUndo(shared.id, { version: 1, by: { kind: "server" }, before: shared });
    const other = store.insert(asked({ origin: { kind: "person", source: "chat", ref: "thread-2", quote: "mine" }, quote: "mine" }), opened());
    store.addRun(other.id, "r4", "thread-2");
    store.addRun(other.id, "r5", "thread-1");
    expect(store.forgetThread("thread-1")).toBe(1);
    expect(store.get(own.id)).toBeUndefined();
    const left = store.get(shared.id)!;
    expect([JSON.stringify(left).includes("thread-1"), left.quote, left.origin.quote, left.title, left.need]).toEqual([false, "", undefined, "Send the July order", "The supplier's price"]);
    expect([store.undoOf(shared.id), store.threadsOf(shared.id)]).toEqual([undefined, ["thread-2"]]);
    expect(store.get(other.id), "what came from elsewhere keeps its words").toMatchObject({ quote: "mine", origin: { quote: "mine" } });
  });
});
