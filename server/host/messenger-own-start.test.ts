import { beforeEach, describe, expect, it } from "vitest";

import type { Demand } from "../../shared/demands.ts";
import type { CoordinatorHost } from "../coordinator.ts";
import { type DemandLifecycle, openDemandLifecycle } from "../demands/lifecycle.ts";
import type { StartRequest } from "../messengers/starts.ts";
import { RuntimeCoordinator } from "../runtime-coordinator.ts";
import { createOwnStart } from "./messenger-own-start.ts";

const demand = (more: Partial<Demand> = {}): Demand => ({ id: "d", line: "line", owner: "bot", owes: "bot", status: "active", person: "p_ana", ...more }) as Demand;
const said = { conversation: "talk", bot: "bot", threadId: "thread", message: "m", text: "It arrived." };

let owed: Demand[], asked: StartRequest[], kept: string[], stoppedAt: unknown[], refuses: boolean | "asked", live: boolean, woke: boolean, began: number | null;
const make = () => createOwnStart({
  demands: { woke: () => woke, began: () => began, at: () => owed, line: () => "line", kept: (all) => { kept.push(...all.map(({ id }) => id)); }, askedToStop: (thread, ends) => { stoppedAt.push([thread, ends]); } },
  live: () => live,
  start: (request) => { asked.push(request); return refuses ? { ok: false, why: refuses === "asked" ? "asked" : "no-permission" } : { ok: true, id: "o" }; },
});

beforeEach(() => { owed = [demand()]; asked = []; kept = []; stoppedAt = []; refuses = false; live = false; woke = true; began = 10; });

describe("what the bot itself owes someone outside (2026-12-27-97, P9, E5)", () => {
  it("is woken as the live record or the kept one says", () => {
    expect(make().woken("thread")).toBe(true);
    woke = false;
    expect(make().woken("thread")).toBe(false);
    live = true;
    expect(make().woken("thread")).toBe(true);
  });

  it("takes what was written before a woken turn began for older than it, and all of it when that is not known", () => {
    expect([make().older("thread", 9), make().older("thread", 10)]).toEqual([true, false]);
    began = null;
    expect(make().older("thread", 10)).toBe(true);
    woke = false;
    expect(make().older("thread", 9)).toBe(false);
  });

  it("starts as the bot's own, about that demand, with who answers for it", () => {
    owed = [demand({ automation: "routine" })];
    make().toContact(said);
    expect(asked).toEqual([{ conversation: "talk", purpose: "to-contact", bot: "bot", origin: { way: "own", demand: "d", person: "p_ana", automation: "routine" }, text: "It arrived.", from: { thread: "thread", message: "m" } }]);
    expect(kept).toEqual([]);
  });

  it.each([
    ["no demand", []],
    ["a demand of another line", [demand({ line: "other" })]],
    ["a demand of another bot", [demand({ owner: "other" })]],
    ["a step the bot does not owe", [demand({ owes: "person" })]],
    ["one already waiting for a yes", [demand({ status: "authorization" })]],
    ["one that was cancelled", [demand({ status: "cancelled" })]],
  ])("starts nothing with %s", (_what, all) => {
    owed = all;
    make().toContact(said);
    expect([asked, kept]).toEqual([[], []]);
  });

  it("delivers what it promised also when the turn closed the demand", () => {
    owed = [demand({ status: "done" })];
    make().toContact(said);
    expect(asked).toHaveLength(1);
  });

  it("asks for no yes when they asked for no more: what is owed them stops there", () => {
    refuses = "asked";
    make().toContact(said);
    expect([kept, stoppedAt]).toEqual([[], [["thread", false]]]);
  });

  it("keeps the demand for a yes when it may not leave", () => {
    refuses = true;
    make().toContact(said);
    expect(kept).toEqual(["d"]);
  });
});

// Through the real demands: the mark that failed as the turn ended is made when the bot next tries to write.
describe("a stop whose mark could not be written as the turn ended", () => {
  it("is made when the bot next tries to write: nothing leaves, and what it owes stops", async () => {
    const coordinator = { validate: () => undefined, busy: () => false, park: () => {}, report: () => {}, changed: () => {}, names: () => ({ requester: "Lia", assignee: "Bot", person: "Ana" }),
      leadOf: () => false, levelOf: () => ({ level: "full" }), run: () => new Promise(() => {}) } as unknown as CoordinatorHost;
    let life!: DemandLifecycle;
    const runtime = new RuntimeCoordinator({ dataDir: ":memory:", host: coordinator, now: () => 1_800_000_000_000, log: () => {},
      demands: (store) => (life = openDemandLifecycle(store, { now: () => 1_800_000_000_000, who: () => ({ person: "p_ana" }), lineOf: () => ({ id: "line", label: "Order", session: true }), rootLine: () => null,
        words: { writing: () => false, pending: () => false }, conversationLost: () => false, sessionDone: () => {}, log: () => {} })) });
    runtime.beginTurn({ id: "turn", address: { botId: "bot", threadId: "thread" }, brief: "Order 7", level: "full", origin: { kind: "outside", event: true } as never });
    const sent: unknown[] = [];
    const own = createOwnStart({
      demands: { woke: () => true, began: () => 0, at: (thread) => life.demandsAt(thread, 1_800_000_000_000), line: () => "line", kept: () => {}, askedToStop: (thread, ends) => { life.askedToStop(thread, ends); } },
      live: () => true,
      // The gate refuses whoever asked for no more (messengers/gate.ts).
      start: (request) => { sent.push(request); return { ok: false, why: "asked" }; },
    });
    const write = life.demands.update;
    life.demands.update = () => { throw new Error("disk"); };
    expect(() => life.askedToStop("thread", true)).toThrow("disk");
    life.demands.update = write;
    expect(life.demands.list({})).toMatchObject([{ status: "active", owes: "bot" }]);
    own.toContact(said);
    expect(sent).toHaveLength(1);
    expect(life.demands.list({})).toMatchObject([{ status: "stalled", reason: "asked-to-stop" }]);
    own.toContact(said);
    expect(life.demands.list({})).toMatchObject([{ status: "stalled", reason: "asked-to-stop" }]);
  });
});

