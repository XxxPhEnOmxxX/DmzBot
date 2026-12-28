// One clock (2026-12-27-81, P14): what a bot asks to be woken for is the next check of a demand, and the conversation
// still shows it with its Cancel.
import { describe, expect, it } from "vitest";

import { ANA, boardWorld } from "../demands/testing/board-world.ts";
import type { Message } from "../store.ts";
import type { WaitRecord } from "../waits.ts";
import { wakePrompt } from "../demands/wake-prompt.ts";
import { createComeBacks } from "./come-backs.ts";
import type { CheckBackRecord, NewCheckBack } from "./check-backs.ts";

const MINUTE = 60_000, HOUR = 60 * MINUTE;

function world() {
  const fx = boardWorld(), rows: Message[] = [], old: CheckBackRecord[] = [], waits: WaitRecord[] = [];
  fx.registry.openSession(fx.lines.ana, "t-ana");
  let on = true;
  const push = (message: object) => { const row = { id: `m${rows.length}`, at: fx.clock.now, ...message } as Message; rows.push(row); return row; };
  const host = createComeBacks({
    old: {
      create: (input: NewCheckBack) => { const record = { ...input, id: "old-new", createdAt: 0 } as CheckBackRecord; old.push(record); return { ok: true as const, record }; },
      list: (bot, thread) => old.filter(({ botId, threadId }) => botId === bot && threadId === thread), get: (id) => old.find((one) => one.id === id) ?? null,
      cancel: (id) => { const at = old.findIndex((one) => one.id === id); return at < 0 ? null : old.splice(at, 1)[0]!; }, threads: (bot) => old.filter(({ botId }) => botId === bot).map(({ threadId }) => threadId),
    },
    life: () => (on ? fx.life : undefined), waits: () => waits, now: () => fx.clock.now, zone: () => "UTC", language: () => undefined,
    store: {
      messagesFor: () => rows, appendMessage: (_thread: string, message: object) => push(message),
      patchMessage: (_thread: string, id: string, patch: Partial<Message>) => { const row = rows.find((one) => one.id === id)!; Object.assign(row, patch); return row; },
    } as never,
    pendingLine: () => rows.findLast(({ checkBack }) => checkBack?.status === "pending")?.checkBack?.id ?? null,
  });
  const turn = { who: { person: ANA, thread: "t-ana", self: "kiwi" }, runDemand: fx.runDemand };
  const input = (note: string, inMs = HOUR, more: Partial<NewCheckBack> = {}): NewCheckBack => ({ botId: "kiwi", threadId: "t-ana", note, dueAt: fx.clock.now + inMs, zone: "UTC", origin: { kind: "user", request: "x" }, ...more });
  const set = (note: string, inMs?: number, more?: Partial<NewCheckBack>) => host.forTurn(turn).create(input(note, inMs, more));
  const made = (result: ReturnType<typeof set>) => { if (!result.ok) throw new Error(result.error); return result.record; };
  const wake = (id: string, run: string) => { fx.life.wakes(run, [id]); return fx.run("t-ana", { id: run, rootId: run }); };
  return { ...fx, host, rows, old, waits, turn, set, made, wake, says: (text: string) => push({ role: "user", kind: "text", text }), lines: () => rows.flatMap(({ checkBack }) => (checkBack ? [checkBack] : [])), turnOff: () => { on = false; } };
}

describe("a check-back", () => {
  it("is the next check of what the turn was asked, with nothing in the old file, and wakes once", () => {
    const fx = world(), { demand, end } = fx.run("t-ana");
    expect(fx.made(fx.set("see if CI passed", HOUR, { condition: "it is merged" }))).toMatchObject({ id: demand.id, dueAt: fx.clock.now + HOUR });
    end();
    expect(fx.get(demand.id)).toMatchObject({ status: "active", owes: "bot", nextCheckAt: fx.clock.now + HOUR, need: "see if CI passed (only if this holds then: it is merged)" });
    expect(fx.old).toEqual([]);
    expect(fx.lines()).toMatchObject([{ id: demand.id, status: "pending", note: "see if CI passed", dueAt: fx.clock.now + HOUR }]);
    expect(fx.host.checkBacks.threads("kiwi")).toEqual(["t-ana"]);
    fx.clock.now += HOUR;
    const woken = fx.wake(demand.id, "r-2");
    fx.host.settle();
    expect(fx.lines()).toMatchObject([{ status: "started", startedAt: fx.clock.now }]);
    woken.end();
    expect(fx.get(demand.id).status).toBe("done");
    expect(fx.host.checkBacks.threads("kiwi")).toEqual([]);
  });

  it("keeps each of two set in one turn, and lists both with those still in the old file", () => {
    const fx = world(), { demand, end } = fx.run("t-ana");
    fx.old.push({ id: "old-1", botId: "kiwi", threadId: "t-ana", note: "before", dueAt: fx.clock.now + MINUTE } as CheckBackRecord);
    const [one, two] = [fx.made(fx.set("first")), fx.made(fx.set("second", 2 * HOUR))];
    end();
    expect(one.id).toBe(demand.id);
    expect(two.id).not.toBe(demand.id);
    expect(fx.get(two.id)).toMatchObject({ status: "active", person: ANA, need: "second", nextCheckAt: fx.clock.now + 2 * HOUR });
    expect(fx.host.forTurn(fx.turn).list("kiwi", "t-ana").map(({ note }) => note)).toEqual(["before", "first", "second"]);
  });

  it("is a demand of its own beside a question to the person, which stands", () => {
    const fx = world(), { demand } = fx.run("t-ana");
    fx.runDemand(fx.turn.who, { do: "update", id: demand.id, owes: "person", need: "the size" });
    expect(fx.made(fx.set("look again")).id).not.toBe(demand.id);
    expect(fx.get(demand.id)).toMatchObject({ status: "waiting", owes: "person", need: "the size" });
  });

  it("ends with a Cancel, the person's or the bot's, and follows what is done with it on a board", () => {
    const fx = world(), { demand, end } = fx.run("t-ana"), other = fx.made(fx.set("first")) && fx.made(fx.set("second")), third = fx.made(fx.set("third"));
    end();
    expect(fx.host.checkBacks.get(other.id)).toMatchObject({ threadId: "t-ana", note: "second" });
    expect(fx.host.checkBacks.cancel(other.id, ANA)).toMatchObject({ id: other.id });
    expect(fx.get(other.id).status).toBe("cancelled");
    expect(fx.host.checkBacks.cancel(other.id, ANA), "once").toBeNull();
    fx.run("t-ana", { id: "r-3", rootId: "r-3" });
    expect(fx.host.forTurn(fx.turn).cancel(third.id)).toMatchObject({ id: third.id });
    fx.runDemand({ person: ANA }, { do: "update", id: demand.id, checkAt: fx.clock.now + 5 * HOUR });
    fx.host.settle();
    expect(fx.lines().map(({ status, dueAt }) => [status, dueAt - fx.clock.now])).toEqual([["pending", 5 * HOUR], ["cancelled", HOUR], ["cancelled", HOUR]]);
    fx.runDemand({ person: ANA }, { do: "cancel", id: demand.id });
    fx.host.settle();
    expect(fx.lines()[0]).toMatchObject({ status: "cancelled" });
  });

  it("refuses what is too near, too far, and the eleventh in a row with nobody writing", () => {
    const fx = world(), error = (result: ReturnType<typeof fx.set>) => (result.ok ? "" : result.error);
    fx.run("t-ana");
    expect(error(fx.set("x", 5_000))).toMatch(/less than a minute/);
    expect(error(fx.set("x", 91 * 24 * HOUR))).toMatch(/90 days/);
    for (let i = 0; i < 10; i++) { fx.clock.now += 1; fx.rows.push({ id: `c${i}`, at: fx.clock.now, role: "bot", kind: "activity", checkBack: { id: `d${i}`, status: "started", dueAt: 1, note: "" } } as Message); }
    expect(error(fx.set("again"))).toMatch(/in a row/);
    fx.clock.now += 1;
    fx.says("go on");
    expect(fx.set("again").ok).toBe(true);
  });

  it("keeps all of a note and a condition as long as the tool takes, for the bot to be told when it is woken", () => {
    const fx = world(), { demand, end } = fx.run("t-ana"), note = `see ${"n".repeat(990)} END`, condition = `it ${"c".repeat(490)} HOLDS`;
    fx.made(fx.set(note, HOUR, { condition }));
    end();
    const kept = fx.get(demand.id), whole = `${note} (only if this holds then: ${condition})`;
    expect(kept.need.length, "what the screens show").toBeLessThanOrEqual(400);
    expect(kept.note).toBe(whole);
    expect(wakePrompt([{ demand: kept }])).toContain(`missing: ${JSON.stringify(whole)}`);
    expect(fx.lines()[0]!.note).toBe(note);
    fx.runDemand({ person: ANA }, { do: "update", id: demand.id, urgent: true });
    fx.runDemand({ person: ANA }, { do: "update", id: demand.id, need: kept.need, checkAt: fx.clock.now + 2 * HOUR });
    expect(fx.get(demand.id).note, "neither a hurry nor saving it as it was shown changes it").toBe(whole);
    fx.runDemand({ person: ANA }, { do: "update", id: demand.id, need: "only the size" });
    expect(fx.get(demand.id), "what is missing is something else now").toMatchObject({ need: "only the size" });
    expect(fx.get(demand.id).note).toBeUndefined();
    fx.run("t-ana", { id: "r-9", rootId: "r-9" });
    expect(fx.get(fx.made(fx.set("short")).id).note, "nothing is kept twice").toBeUndefined();
  });

  it("goes on from a restart with the line it left, and with the feature off is as it was", () => {
    const fx = world(), { demand, end } = fx.run("t-ana");
    fx.set("look");
    end();
    const again = createComeBacks({ ...fx.host.deps });
    again.start();
    expect(again.checkBacks.threads("kiwi")).toEqual(["t-ana"]);
    fx.runDemand({ person: ANA }, { do: "cancel", id: demand.id });
    again.settle();
    expect(fx.lines()).toMatchObject([{ status: "cancelled" }]);
    fx.turnOff();
    expect(fx.made(fx.host.forTurn(fx.turn).create({ botId: "kiwi", threadId: "t-ana", note: "n", dueAt: 1, zone: "UTC", origin: { kind: "user", request: "x" } })).id).toBe("old-new");
    expect(fx.host.waits(fx.turn)).toBeNull();
  });
});

describe("a wait", () => {
  const wait = (fx: ReturnType<typeof world>, more: Partial<WaitRecord> = {}): WaitRecord => {
    const one = { id: "w1", botId: "kiwi", threadId: "t-ana", label: "the build", followUp: "publish it", expiresAt: fx.clock.now + 24 * HOUR, ...more } as WaitRecord;
    const demand = fx.host.waits(fx.turn)!.hold(one);
    const kept = { ...one, demand };
    fx.waits.push(kept);
    return kept;
  };

  it("keeps what the turn was asked open, waiting for what is outside, and wakes it when it comes", () => {
    const fx = world(), { demand, end } = fx.run("t-ana"), kept = wait(fx);
    end();
    expect(kept.demand).toBe(demand.id);
    expect(fx.get(demand.id)).toMatchObject({ status: "waiting", owes: "outside", need: "the build, then: publish it" });
    expect(fx.get(demand.id).nextCheckAt, "the wait says so first").toBeGreaterThan(kept.expiresAt);
    expect(fx.host.waitOver({ ...kept, ending: { status: "fired", text: "" } })).toBe(true);
    expect(fx.get(demand.id)).toMatchObject({ status: "active", owes: "bot", nextCheckAt: fx.clock.now, need: "it happened: the build. Now: publish it" });
    expect(fx.life.why(demand.id)).toBe("dependency");
    fx.wake(demand.id, "r-2").end();
    expect(fx.get(demand.id).status).toBe("done");
  });

  it("that ran out wakes it to say so, and one cancelled ends it", () => {
    const fx = world(), first = fx.run("t-ana"), kept = wait(fx), other = wait(fx, { id: "w2", label: "the file" });
    first.end();
    expect(other.demand).not.toBe(kept.demand);
    fx.host.waitOver({ ...kept, ending: { status: "expired", text: "" } });
    expect(fx.get(kept.demand!)).toMatchObject({ status: "active", nextCheckAt: fx.clock.now, need: "it did not happen in time: the build. It was for: publish it" });
    fx.host.waitOver(other);
    expect(fx.get(other.demand!).status).toBe("cancelled");
    expect(fx.host.waitOver({ ...other, ending: { status: "fired", text: "" } }), "what was ended is not begun again").toBe(true);
    expect(fx.get(other.demand!).status).toBe("cancelled");
  });

  it("keeps all of a long follow-up through its end, with no secret in it", () => {
    const fx = world(), { demand, end } = fx.run("t-ana"), key = `sk-ant-api03-${"a".repeat(80)}`, followUp = `publish ${"f".repeat(1850)} ${key} END`, label = "b".repeat(120), kept = wait(fx, { label, followUp });
    end();
    expect(fx.get(demand.id).note).toMatch(/^b{120}, then: publish f+ .* END$/u);
    for (const status of ["fired", "expired"] as const) {
      fx.host.waitOver({ ...kept, ending: { status, text: "" } });
      expect(fx.get(demand.id).note, status).toMatch(/ publish f+ .* END$/u);
      expect(JSON.stringify(fx.get(demand.id))).not.toContain(key);
    }
  });

  it("of before, or with the feature off, goes the way it went", () => {
    const fx = world(), { end } = fx.run("t-ana"), kept = wait(fx);
    end();
    expect(fx.host.waitOver({ ...kept, demand: undefined, ending: { status: "fired", text: "" } })).toBe(false);
    fx.turnOff();
    expect(fx.host.waitOver({ ...kept, ending: { status: "fired", text: "" } })).toBe(false);
  });
});
