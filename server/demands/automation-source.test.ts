// Each run of an automation is owed on its own (2026-12-27-81, P9): through the real coordinator, whatever ends the run.
import { describe, expect, it } from "vitest";

import type { CoordinatorHost, HostTurnResult } from "../coordinator.ts";
import { ROUTINE_SUPERSEDED } from "../routine-execution.ts";
import { RESPONSIBLE_WAIT } from "../routine-waits.ts";
import type { RoutineRun } from "../routines.ts";
import { RuntimeCoordinator } from "../runtime-coordinator.ts";
import { createAutomationSource } from "./automation-source.ts";
import { checkDemands } from "./invariants.ts";
import { type DemandLifecycle, openDemandLifecycle } from "./lifecycle.ts";

const flush = async () => { for (let n = 0; n < 3; n++) await new Promise<void>((resolve) => { setImmediate(resolve); }); };
const cards = { cards: { question: "Which size?", ids: ["card-1"] } };

function fixture() {
  let turns = 0, life!: DemandLifecycle;
  const runs: RoutineRun[] = [], ended: string[][] = [], logged: string[] = [], authors = new Map<string, string>(), subjects = new Set<string>();
  const source = createAutomationSource({
    forThread: (thread) => runs.findLast((run) => run.threadId === thread && ["running", "waiting"].includes(run.status)) ?? runs.findLast((run) => run.threadId === thread) ?? null,
  });
  const held = new Map<string, (result: HostTurnResult) => void>();
  const host = {
    validate: () => undefined, busy: () => false, park: () => {}, report: () => {}, changed: () => {}, names: () => ({ requester: "Ana", assignee: "Kiwi", person: "Ana" }),
    leadOf: () => false, levelOf: () => ({ level: "full" }), run: (node: { id: string }) => new Promise((resolve) => { held.set(node.id, resolve); }),
  } as unknown as CoordinatorHost;
  const coordinator = new RuntimeCoordinator({
    dataDir: ":memory:", host, now: Date.now, log: () => {},
    demands: (runtime) => (life = openDemandLifecycle(runtime, {
      now: Date.now, automations: source,
      who: ({ id }) => { const automation = authors.get(id); return { person: "p_ana", ...(automation ? { automation } : {}) }; },
      lineOf: ({ thread }) => (subjects.has(thread) ? { id: `line-${thread}`, label: "Order", session: true } : { id: "line-kiwi-ana", label: "", session: false }),
      rootLine: () => null, words: { writing: () => false, pending: () => false }, conversationLost: () => false, sessionDone: (thread, outcome) => { ended.push([thread, outcome]); }, log: (line) => { logged.push(line); },
    })),
  });
  const run = (id: string, more: Partial<RoutineRun> = {}): RoutineRun => {
    const one = { id, routineId: "r-1", routineName: "Morning check", botId: "kiwi", target: "bot", status: "running", threadId: `t-${id}`, scheduledFor: 1, manual: false, createdAt: 1, runOn: "computer", ...more } as RoutineRun;
    runs.push(one);
    return one;
  };
  const turn = (one: RoutineRun) => {
    const id = `turn-${++turns}`;
    authors.set(id, one.routineId);
    coordinator.beginTurn({ id, address: { botId: "kiwi", threadId: one.threadId! }, brief: "[Scheduled] PRIVATE-WORDS", level: "full", origin: { kind: "outside", ...(one.webhookId ? { event: true } : { routine: one.routineId }) } as never });
    return id;
  };
  const says = (text: string, thread: string) => { const id = `turn-${++turns}`; coordinator.beginTurn({ id, address: { botId: "kiwi", threadId: thread }, brief: text, level: "full", origin: { kind: "user", request: text } }); return id; };
  const end = async (id: string, result: Partial<HostTurnResult> = {}) => { const full = { ok: true, text: "Done.", ...result }, go = held.get(id); if (go) go(full); else coordinator.endTurn(id, full); await flush(); };
  /** As the queue does: the run says how it ended before its turn is stopped. */
  const stop = async (one: RoutineRun, how: Partial<RoutineRun>) => { Object.assign(one, how); life.runChanged(one); coordinator.stopAwaitingDirect(one.threadId!); await flush(); };
  const all = () => life.demands.list({});
  const only = () => { expect(all()).toHaveLength(1); return all()[0]!; };
  const sound = () => { expect(checkDemands(life.demands)).toEqual([]); expect(logged).toEqual([]); };
  return { run, turn, says, end, stop, all, only, sound, ended, subjects, life: () => life };
}
type Fixture = ReturnType<typeof fixture>;
const asking = async (fx: Fixture, one = fx.run("a")) => { await fx.end(fx.turn(one), cards); one.status = "waiting"; return one; };

describe("a run of a routine", () => {
  it("opens a demand of its responsible, by the routine's name, and ends its session when it is done", async () => {
    const fx = fixture(), one = fx.run("a"), turn = fx.turn(one);
    expect(fx.only()).toMatchObject({ requester: { kind: "routine", ref: "r-1" }, person: "p_ana", title: "Morning check", label: "", quote: "", status: "active", run: { id: "a", thread: "t-a" } });
    expect(JSON.stringify(fx.only()), "nothing of what it was told").not.toContain("PRIVATE-WORDS");
    one.status = "completed";
    await fx.end(turn);
    expect(fx.only().status).toBe("done");
    expect(fx.ended).toEqual([["t-a", "done"]]);
    fx.sound();
  });

  it("leaves the demand open when its question expires, and the answer goes on in the same session", async () => {
    const fx = fixture(), one = await asking(fx), { id } = fx.only();
    await fx.stop(one, { status: "failed", error: "Nobody answered", errorCode: "routines.server.questionExpired" as never });
    expect(fx.only()).toMatchObject({ status: "waiting", owes: "person", person: "p_ana", reason: "question" });
    expect(fx.ended).toEqual([]);
    const answer = fx.says("Large", "t-a");
    expect(fx.only()).toMatchObject({ id, status: "active", owes: "bot", asked: 0 });
    await fx.end(answer);
    expect(fx.only().status).toBe("done");
    expect(fx.ended).toEqual([["t-a", "done"]]);
    fx.sound();
  });

  it("does not close what the run before it still waits for, in its own conversation or in one they share", async () => {
    for (const shared of [{}, { sameConversation: true as const, threadId: "t-same" }]) {
      const fx = fixture(), first = await asking(fx, fx.run("a", shared));
      await fx.stop(first, { status: "cancelled", error: ROUTINE_SUPERSEDED });
      const next = fx.run("b", shared), turn = fx.turn(next);
      expect(fx.all().map(({ status, run }) => [run?.id, status]).sort()).toEqual([["a", "waiting"], ["b", "active"]]);
      next.status = "completed";
      await fx.end(turn);
      expect(fx.life().demands.list({ open: true })).toMatchObject([{ status: "waiting", run: { id: "a" } }]);
      expect(fx.ended).toEqual("threadId" in shared ? [] : [["t-b", "done"]]);
      fx.sound();
    }
  });

  it("goes on with its demand when it is tried again, and only then", async () => {
    const fx = fixture(), one = fx.run("a", { threadId: "t-same", sameConversation: true });
    await fx.end(fx.turn(one), { ok: false, text: "boom" });
    expect(fx.only()).toMatchObject({ status: "active", reason: "failure" });
    const again = fx.turn(one);
    expect(fx.all()).toHaveLength(1);
    await fx.end(again, { ok: false, text: "boom" });
    expect(fx.only()).toMatchObject({ status: "stalled" });
    one.status = "failed";
    fx.turn(fx.run("b", { threadId: "t-same", sameConversation: true }));
    expect(fx.all()).toHaveLength(2);
    fx.sound();
  });

  it("is cancelled with the run that a person stops, though no turn of it goes on, and by nothing the server ends", async () => {
    const fx = fixture(), one = fx.run("a");
    fx.turn(one);
    await fx.stop(one, { status: "cancelled" });
    expect(fx.only().status).toBe("cancelled");
    const waits = fx.run("b"), turn = fx.turn(waits);
    Object.assign(waits, { status: "waiting", attention: RESPONSIBLE_WAIT });
    await fx.end(turn);
    expect(fx.life().demands.list({ open: true })).toMatchObject([{ status: "authorization", owes: "person", person: "p_ana" }]);
    Object.assign(waits, { status: "cancelled" });
    fx.life().runChanged(waits);
    expect(fx.life().demands.list({ open: true })).toEqual([]);
    const long = fx.run("c");
    fx.turn(long);
    await fx.stop(long, { status: "failed", error: "It ran for too long" });
    expect(fx.life().demands.list({ open: true })).toMatchObject([{ status: "active", reason: "failure" }]);
    fx.sound();
  });

  it("keeps on the demand that its words were not confirmed", () => {
    const fx = fixture();
    fx.turn(fx.run("a", { unconfirmed: true }));
    expect(fx.only().run).toMatchObject({ unconfirmed: true });
  });

  it("leaves alone what a person asks in its conversation while it waits", async () => {
    const fx = fixture(), one = await asking(fx);
    await fx.end(fx.says("What time is it?", one.threadId!));
    expect(fx.all().map(({ title, status }) => [title, status]).sort()).toEqual([["Morning check", "waiting"], ["What time is it?", "done"]]);
    fx.sound();
  });
});

describe("a notice of a channel", () => {
  const notice = (fx: Fixture, id: string, batchRef = id) => { fx.subjects.add("t-order"); return fx.run(id, { routineId: "c-1", webhookId: "c-1", routineName: "Work orders", batchRef, threadId: "t-order" }); };
  /** Declared by the bot, whose tool sets who owes the step. */
  const outside = (fx: Fixture) => { const [one] = fx.life().demands.list({ open: true }); fx.life().demands.update(one!.id, one!.version, { status: "waiting", owes: "outside" }, { kind: "updated", at: Date.now(), by: { kind: "bot", ref: "kiwi" } }); return one!.id; };

  it("opens one of the channel's, labelled by its configuration, and the next goes on with it while someone outside owes the step", async () => {
    const fx = fixture(), first = notice(fx, "a"), turn = fx.turn(first);
    expect(fx.only()).toMatchObject({ requester: { kind: "channel", ref: "line-t-order" }, title: "Work orders", label: "Order", quote: "" });
    const id = outside(fx);
    first.status = "completed";
    await fx.end(turn);
    expect(fx.only().status).toBe("waiting");
    const next = notice(fx, "b"), later = fx.turn(next);
    expect(fx.only()).toMatchObject({ id, status: "active", owes: "bot", run: { id: "b" } });
    next.status = "completed";
    await fx.end(later);
    expect(fx.only().status).toBe("done");
    expect(fx.ended).toEqual([["t-order", "done"]]);
    fx.sound();
  });

  it("told again opens no other, though the queue gave it another run", async () => {
    const fx = fixture(), first = notice(fx, "a", "batch-1");
    await fx.end(fx.turn(first), { ok: false, text: "boom" });
    first.status = "cancelled";
    fx.turn(notice(fx, "b", "batch-1"));
    expect(fx.only()).toMatchObject({ status: "active", run: { id: "batch-1" } });
    fx.sound();
  });

  it("closes what is open there when the flow ends the subject, with the event as evidence", async () => {
    const fx = fixture();
    await fx.end(fx.turn(notice(fx, "a")), cards);
    fx.life().subjectClosed("t-order", "OrderDone");
    expect(fx.only()).toMatchObject({ status: "done", evidence: "OrderDone", nextCheckAt: null });
    fx.life().subjectClosed("t-order", "OrderDone");
    fx.sound();
  });
});
