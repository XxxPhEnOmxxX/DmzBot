// What a bot of a group cannot settle goes up to the group's resource bot (2026-12-27-81, P8): through the real coordinator.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import type { Demand } from "../../shared/demands.ts";
import type { CoordinatorHost, HostTurnResult } from "../coordinator.ts";
import { RuntimeCoordinator } from "../runtime-coordinator.ts";
import type { EscalateDeps } from "./escalate.ts";
import { checkDemands } from "./invariants.ts";
import { type DemandLifecycle, openDemandLifecycle } from "./lifecycle.ts";

const HOUR = 60 * 60_000, DAY = 24 * HOUR;
const flush = () => new Promise<void>((resolve) => setImmediate(resolve));

function fixture(more: Partial<EscalateDeps> = {}, quietUntil: (person: string, at: number) => number | null = () => null, dataDir = ":memory:") {
  let now = 1_800_000_000_000, turns = 0, life!: DemandLifecycle;
  const logged: string[] = [];
  const host = { validate: () => undefined, busy: () => false, park: () => {}, report: () => {}, changed: () => {}, names: () => ({ requester: "Ana", assignee: "Kiwi", person: "Ana" }),
    leadOf: () => false, levelOf: () => ({ level: "full" }), run: () => new Promise(() => {}) } as unknown as CoordinatorHost;
  const coordinator = new RuntimeCoordinator({
    dataDir, host, now: () => now, log: () => {},
    demands: (runtime) => (life = openDemandLifecycle(runtime, {
      now: () => now, who: ({ origin, assignee }) => ({ person: origin.kind !== "person" ? null : assignee.botId === "helper" ? "p_bea" : "p_ana", ...(origin.kind === "routine" ? { automation: origin.ref! } : {}) }),
      lineOf: ({ bot, thread }) => ({ id: `line-${bot}-${thread}`, label: "Order", session: false }), rootLine: () => ({ origin: "item", id: "line-x" }),
      words: { writing: () => false, pending: () => false }, conversationLost: () => false, sessionDone: () => {}, log: (line) => { logged.push(line); }, quietUntil,
      raise: {
        resourceOf: (bot) => (bot === "alone" ? null : { bot: "helper", person: "p_bea", line: "line-helper-t-bea" }),
        automationOf: ({ requester }) => (requester.kind === "routine" ? requester.ref : undefined),
        need: () => null, title: ({ cause, label }) => `Help: ${cause} (${label})`, ...more,
      },
    })),
  });
  const begin = (text: string, { bot = "kiwi", thread = `t-${bot}`, wakes, routine }: { bot?: string; thread?: string; wakes?: string[]; routine?: string } = {}) => {
    const id = `turn-${++turns}`;
    coordinator.beginTurn({ id, address: { botId: bot, threadId: thread }, brief: text, level: "full", origin: routine ? { kind: "outside", routine } as never : { kind: "user", request: text }, ...(wakes ? { wakes } : {}) });
    return id;
  };
  const end = async (id: string, result: Partial<HostTurnResult> = {}) => { coordinator.endTurn(id, { ok: true, text: "Done.", ...result }); await flush(); };
  const fail = async (text: string, options: Parameters<typeof begin>[1] = {}) => { await end(begin(text, options), { ok: false, text: "boom" }); };
  const all = () => life.demands.list({}), raised = () => all().filter((one) => one.raised), of = (bot: string) => all().filter((one) => one.owner === bot && !one.raised);
  const get = (one: Demand) => life.demands.get(one.id)!;
  /** The resource bot reads what came up and asks its person, who answers. */
  const reply = async (words: string, child: Demand | undefined, ok = true) => { const turn = begin(words, { bot: "helper", thread: "t-bea" }); expect(life.write.join("t-bea", life.demands.get(child!.id)!)).toMatchObject({ id: child!.id }); await end(turn, { ok }); };
  const settle = async (words: string) => { await end(begin("wake", { bot: "helper", thread: "t-bea", wakes: raised().map(({ id }) => id) })); await reply(words, raised()[0]); };
  const sound = () => { expect(checkDemands(life.demands)).toEqual([]); expect(logged).toEqual([]); };
  return { life: () => life, begin, end, fail, all, raised, of, get, settle, reply, sound, now: () => now, pass: (ms: number) => { now += ms; } };
}

describe("what a bot cannot settle", () => {
  it("goes up when it fails: the resource bot gets one of its own, with the kind, the state and why, and none of its words", async () => {
    const fx = fixture();
    await fx.fail("Order SECRET-SHIRTS");
    const [original] = fx.of("kiwi"), [child] = fx.raised();
    expect(child).toMatchObject({ owner: "helper", line: "line-helper-t-bea", person: "p_bea", requester: { kind: "bot", ref: "kiwi" }, status: "active", owes: "bot", label: "Order",
      title: "Help: failure (Order)", raised: { bot: "kiwi", cause: "failure", count: 1 }, rootLine: { origin: "item", id: "line-x" }, nextCheckAt: fx.now() });
    expect(JSON.stringify(child)).not.toContain("SECRET");
    expect(fx.life().demands.linksOf(child!.id)).toEqual([{ from: original!.id, to: child!.id, kind: "depends" }]);
    expect(fx.life().free(original!), "it waits for the answer").toBe(false);
    fx.sound();
  });

  it("goes up when it waits for a yes, and the person is still asked for it", () => {
    const fx = fixture(), turn = fx.begin("Order shirts");
    fx.life().askedYes([fx.of("kiwi")[0]!.id], "p_ana");
    void fx.end(turn);
    expect(fx.raised()).toMatchObject([{ raised: { cause: "authorization" } }]);
    expect(fx.life().free(fx.of("kiwi")[0]!)).toBe(true);
    fx.sound();
  });

  it("goes up when it stalls", () => {
    const fx = fixture();
    fx.begin("Order shirts");
    fx.life().halt(fx.of("kiwi")[0]!, "no-answer");
    expect(fx.raised()).toMatchObject([{ raised: { cause: "no-answer" } }]);
    fx.sound();
  });

  it("says what is missing only when that may leave the line, and what came from outside stays marked so", async () => {
    const fx = fixture({ need: () => ({ text: "the new price", outside: true }) }), bare = fixture();
    await fx.fail("Order shirts"); await bare.fail("Order shirts");
    expect(fx.raised()[0]).toMatchObject({ need: "the new price", origin: { kind: "outside", source: "webhook" } });
    expect(bare.raised()[0]).toMatchObject({ need: "", origin: { kind: "outside", source: "peer" } });
  });

  it("is told with what was read where its words were written, both up and back, and nowhere they were not said", async () => {
    const words = (fx: ReturnType<typeof fixture>, { id }: Demand) => fx.life().wordsFrom(id).sort();
    const fx = fixture({ need: () => ({ text: "the new price", outside: false }) }), bare = fixture();
    await fx.fail("Order shirts"); await bare.fail("Order shirts");
    expect([words(fx, fx.raised()[0]!), words(bare, bare.raised()[0]!)], "what is missing goes up only when it was said").toEqual([["t-kiwi"], []]);
    expect(words(fx, fx.of("kiwi")[0]!), "nothing came back yet").toEqual(["t-kiwi"]);
    await fx.settle("Use the old price");
    expect(fx.get(fx.raised()[0]!).status).toBe("done");
    expect(words(fx, fx.of("kiwi")[0]!)).toEqual(["t-bea", "t-kiwi"]);
  });

  it("waits for the end of the quiet hours of the person it asks", async () => {
    const fx = fixture({}, (person, at) => (person === "p_bea" ? at + 5 * HOUR : null));
    await fx.fail("Order shirts");
    expect(fx.raised()[0]!.nextCheckAt).toBe(fx.now() + 5 * HOUR);
  });

  it("comes back with the answer: the resource bot asked its person, and what they said wakes the first bot", async () => {
    const fx = fixture();
    await fx.fail("Order shirts");
    const [original] = fx.of("kiwi"), [child] = fx.raised();
    await fx.end(fx.begin("wake", { bot: "helper", thread: "t-bea", wakes: [child!.id] }));
    expect(fx.get(child!)).toMatchObject({ status: "waiting", owes: "person", person: "p_bea", reason: "question", asked: 1 });
    await fx.reply("Use the old price", child);
    expect(fx.get(child!).status).toBe("done");
    expect(fx.get(original!)).toMatchObject({ status: "active", owes: "bot", reason: null, nextCheckAt: fx.now() });
    expect(fx.life().why(original!.id)).toBe("answer");
    expect(fx.life().toldFromAbove(original!.id)).toEqual(["Use the old price"]);
    await fx.end(fx.begin("wake", { wakes: [original!.id] }));
    expect(fx.life().toldFromAbove(original!.id), "it heard it").toEqual([]);
    expect(fx.get(original!).status).not.toBe("stalled");
    fx.sound();
  });

  it("is not answered by what its person writes of something else: only the bot says which words are the answer", async () => {
    const fx = fixture();
    await fx.fail("Order shirts");
    const [original] = fx.of("kiwi"), [child] = fx.raised();
    await fx.end(fx.begin("wake", { bot: "helper", thread: "t-bea", wakes: [child!.id] }));
    await fx.end(fx.begin("What is on the menu today?", { bot: "helper", thread: "t-bea" }));
    expect(fx.of("helper"), "it is a request of its own").toMatchObject([{ status: "done", title: "What is on the menu today?" }]);
    expect(fx.get(child!)).toMatchObject({ status: "waiting", owes: "person", person: "p_bea", asked: 1 });
    expect(fx.life().free(original!), "it still waits").toBe(false);
    expect(fx.life().toldFromAbove(original!.id)).toEqual([]);
    await fx.reply("Use the old price", child);
    expect(fx.life().toldFromAbove(original!.id)).toEqual(["Use the old price"]);
    fx.sound();
  });

  it("keeps the answer when the turn that heard it fails", async () => {
    const fx = fixture();
    await fx.fail("Order shirts");
    const [original] = fx.of("kiwi"), [child] = fx.raised();
    await fx.end(fx.begin("wake", { bot: "helper", thread: "t-bea", wakes: [child!.id] }));
    await fx.reply("Use the old price", child, false);
    await fx.end(fx.begin("wake", { bot: "helper", thread: "t-bea", wakes: [child!.id] }));
    expect(fx.get(child!).status).toBe("done");
    expect(fx.life().toldFromAbove(original!.id)).toEqual(["Use the old price"]);
    fx.sound();
  });

  it("comes back with what the resource bot settled by itself, and nobody is asked", async () => {
    const fx = fixture();
    await fx.fail("Order shirts");
    const [original] = fx.of("kiwi"), [child] = fx.raised(), turn = fx.begin("wake", { bot: "helper", thread: "t-bea", wakes: [child!.id] });
    fx.life().write.change(fx.get(child!), { status: "done", reason: null, nextCheckAt: null, evidence: "The price list is back" }, "closed", { kind: "bot", ref: "helper" });
    await fx.end(turn);
    expect(fx.get(child!)).toMatchObject({ status: "done", asked: 0 });
    expect(fx.life().toldFromAbove(original!.id)).toEqual(["The price list is back"]);
    fx.sound();
  });

  it("does not ask the same person twice: what they were already asked does not go up to a bot that would ask them again", async () => {
    const own = { resourceOf: () => ({ bot: "helper", person: "p_ana", line: "line-helper-t-ana" }) };
    const yes = fixture(own), turn = yes.begin("Order shirts");
    yes.life().askedYes([yes.of("kiwi")[0]!.id], "p_ana"); await yes.end(turn);
    expect(yes.raised(), "a yes").toEqual([]);
    yes.life().halt(yes.of("kiwi")[0]!, "no-answer");
    expect(yes.raised(), "three questions").toEqual([]);
    expect(yes.of("kiwi")[0]).toMatchObject({ status: "stalled", reason: "no-answer" });

    const failed = fixture(own);
    await failed.fail("Order shirts");
    expect(failed.raised(), "nobody asked them of a failure").toMatchObject([{ status: "active", person: "p_ana" }]);
    const again = failed.begin("wake", { wakes: [failed.of("kiwi")[0]!.id] });
    failed.life().askedYes([failed.of("kiwi")[0]!.id], "p_ana"); await failed.end(again);
    expect(failed.raised(), "the yes is the one question").toMatchObject([{ status: "cancelled" }]);
    failed.sound();
  });

  it("counts each time its person is asked, also when the bot said meanwhile how it stands", async () => {
    const fx = fixture();
    const turn = fx.begin("Order shirts"), [made] = fx.of("kiwi");
    fx.life().write.declare(fx.life().write.change(made!, { status: "waiting", owes: "person", reason: null, asked: 1, askedAt: fx.now(), nextCheckAt: fx.now() + DAY }, "updated", { kind: "bot", ref: "kiwi" }), true);
    await fx.end(turn);
    expect(fx.get(made!).asked).toBe(1);
    fx.pass(DAY);
    const woken = fx.begin("wake", { wakes: [made!.id] });
    fx.life().write.declare(fx.life().write.change(fx.get(made!), { need: "the sizes" }, "updated", { kind: "bot", ref: "kiwi" }));
    await fx.end(woken);
    expect(fx.get(made!)).toMatchObject({ asked: 2, askedAt: fx.now(), owes: "person" });
    fx.sound();
  });

  it("comes back too when the answer was given on the board, with no word in the conversation", async () => {
    const fx = fixture();
    await fx.fail("Order shirts");
    const [original] = fx.of("kiwi"), [child] = fx.raised();
    await fx.end(fx.begin("wake", { bot: "helper", thread: "t-bea", wakes: [child!.id] }));
    fx.life().write.change(fx.get(child!), { status: "active", owes: "bot", reason: null, asked: 0, askedAt: null, answer: { by: "person", text: "Use the old price" }, nextCheckAt: fx.now() }, "answered", { kind: "person", ref: "p_bea" }, "answer");
    fx.pass(1_000);
    await fx.end(fx.begin("wake", { bot: "helper", thread: "t-bea", wakes: [child!.id] }));
    expect(fx.get(child!).status).toBe("done");
    expect(fx.life().toldFromAbove(original!.id)).toEqual(["Use the old price"]);
    fx.sound();
  });

  it("stays asked, and the first bot's work open, when that bot says it still waits; without a word its answer ends both", async () => {
    for (const waits of [true, false]) {
      const fx = fixture();
      await fx.fail("Order shirts");
      const [original] = fx.of("kiwi"), [child] = fx.raised(), turn = fx.begin("Order shirts");
      if (waits) fx.life().write.declare(fx.get(original!));
      await fx.end(turn);
      expect([fx.get(original!), fx.get(child!)]).toMatchObject(waits ? [{ status: "waiting", owes: "bot", reason: "depends" }, { status: "active" }] : [{ status: "done" }, { status: "cancelled" }]);
      if (waits) {
        await fx.settle("Use the old price");
        expect(fx.get(original!)).toMatchObject({ status: "active", reason: null, nextCheckAt: fx.now() });
        expect(fx.life().toldFromAbove(original!.id)).toEqual(["Use the old price"]);
      }
      fx.sound();
    }
  });

  it("brings back one that had stalled, and only tells one that waits for a yes: the answer is no yes", async () => {
    const fx = fixture();
    fx.begin("Order shirts", { thread: "t-1" }); fx.life().halt(fx.of("kiwi")[0]!, "no-answer");
    await fx.settle("Go on without them");
    expect(fx.of("kiwi")[0]).toMatchObject({ status: "active", nextCheckAt: fx.now() });
    const held = fixture();
    const turn = held.begin("Order shirts"); held.life().askedYes([held.of("kiwi")[0]!.id], "p_ana"); await held.end(turn);
    await held.settle("Fine by me");
    expect(held.of("kiwi")[0]).toMatchObject({ status: "authorization", owes: "person", person: "p_ana", nextCheckAt: held.now() });
  });

  it("stalls with it when nobody answers there, and a late answer brings both back", async () => {
    const fx = fixture();
    await fx.fail("Order shirts");
    const [original] = fx.of("kiwi"), [child] = fx.raised();
    await fx.end(fx.begin("wake", { bot: "helper", thread: "t-bea", wakes: [child!.id] }));
    fx.life().halt(fx.get(child!), "no-answer");
    expect(fx.get(original!)).toMatchObject({ status: "stalled", reason: "failure", nextCheckAt: null });
    expect(fx.raised(), "no second step up").toHaveLength(1);
    await fx.reply("Sorry: the old price", child);
    expect(fx.get(original!)).toMatchObject({ status: "active", nextCheckAt: fx.now() });
    fx.sound();
  });

  it("does not go up from the resource bot itself, nor where there is none", async () => {
    const fx = fixture();
    await fx.fail("Order shirts", { bot: "helper" }); await fx.fail("Order shirts", { bot: "alone" });
    expect(fx.raised()).toEqual([]);
    await fx.fail("Order shirts");
    fx.life().halt(fx.raised()[0]!, "no-answer");
    expect(fx.raised()).toHaveLength(1);
    fx.sound();
  });

  it("is one for fifty failures of an automation, with the count; another reason or automation has its own", async () => {
    const fx = fixture();
    for (let n = 0; n < 50; n++) await fx.fail(`Run ${n}`, { routine: "nightly", thread: `run-${n}` });
    expect(fx.raised()).toMatchObject([{ raised: { by: "nightly", cause: "failure", count: 50 } }]);
    await fx.fail("Run", { routine: "weekly", thread: "w-1" });
    fx.begin("Run", { routine: "nightly", thread: "n-1" });
    fx.life().halt(fx.life().demands.openIn("n-1")[0]!, "limit");
    expect(fx.raised().map(({ raised }) => [raised!.by, raised!.cause, raised!.count])).toEqual([["nightly", "failure", 50], ["weekly", "failure", 1], ["nightly", "limit", 1]]);
    fx.sound();
  });

  it("is taken back when the first bot no longer needs it", async () => {
    const fx = fixture();
    await fx.fail("Order shirts");
    await fx.end(fx.begin("Order shirts"));
    expect(fx.of("kiwi")).toMatchObject([{ status: "done" }]);
    expect(fx.raised()).toMatchObject([{ status: "cancelled" }]);
    fx.sound();
  });

  it("is taken back when the first bot, or the conversation it worked in, is deleted", async () => {
    for (const gone of ["bot", "thread"] as const) {
      const fx = fixture();
      await fx.fail("Order shirts");
      if (gone === "bot") fx.life().botGone("kiwi"); else fx.life().threadGone("t-kiwi");
      expect(fx.all(), gone).toMatchObject([{ owner: "helper", status: "cancelled" }]);
      fx.sound();
    }
  });

  it("keeps the first bot's demand as it was when nothing can go up", async () => {
    const fx = fixture({ resourceOf: () => { throw new Error("identity.db"); } });
    await fx.fail("Order shirts");
    expect(fx.of("kiwi")).toMatchObject([{ status: "active", reason: "failure", nextCheckAt: fx.now() + DAY }]);
  });
});

describe("what is owed to who asked for no more", () => {
  /** As the intake does it: the mark, then the session ends. */
  const stop = (fx: ReturnType<typeof fixture>) => { fx.life().askedToStop("t-kiwi", true); fx.life().sessionCancelled("t-kiwi", null); };
  const held = async () => {
    const fx = fixture();
    fx.begin("Order shirts"); fx.life().halt(fx.of("kiwi")[0]!, "no-answer");
    return fx;
  };
  const clean = async () => {
    const fx = fixture();
    await fx.end(fx.begin("Order shirts"));
    const [one] = fx.of("kiwi");
    fx.life().demands.update(one!.id, one!.version, { status: "waiting", owes: "bot", reason: null, closedAt: null, nextCheckAt: fx.now() + DAY }, { kind: "reopened", at: fx.now(), by: { kind: "server" } });
    return fx;
  };
  const failing = async () => { const fx = fixture(); await fx.fail("Order shirts"); return fx; };

  it("goes up once, and what comes back closes it: it is never the bot's to do again", async () => {
    for (const from of [clean, failing, held]) {
      const fx = await from();
      stop(fx);
      expect(fx.of("kiwi")).toMatchObject([{ status: "stalled", reason: "asked-to-stop" }]);
      expect(fx.raised()).toMatchObject([{ status: "active", raised: { cause: "asked-to-stop", count: 1 } }]);
      await fx.settle("Tell the front desk");
      expect(fx.of("kiwi")).toMatchObject([{ status: "done", reason: null, nextCheckAt: null, evidence: "Tell the front desk" }]);
      expect(fx.raised()).toHaveLength(1);
      fx.sound();
    }
  });

  it("stays stopped, and goes up no more, when what went up fails or is cancelled", async () => {
    for (const end of ["fails", "cancelled"] as const) {
      const fx = await failing();
      stop(fx);
      const [child] = fx.raised();
      if (end === "fails") fx.life().halt(child!, "no-answer");
      else fx.life().demands.update(child!.id, fx.get(child!).version, { status: "cancelled", reason: null, nextCheckAt: null }, { kind: "cancelled", at: fx.now(), by: { kind: "server" } });
      fx.pass(3 * DAY);
      fx.life().askedToStop("t-kiwi", true);
      expect(fx.of("kiwi"), end).toMatchObject([{ status: "stalled", reason: "asked-to-stop", nextCheckAt: null }]);
      expect(fx.raised(), end).toHaveLength(1);
    }
  });

  it("stays so over a restart of the server, with no second step up", async () => {
    const dir = mkdtempSync(join(tmpdir(), "dmz-escalate-"));
    try {
      const fx = fixture({}, undefined, dir);
      await fx.fail("Order shirts");
      stop(fx);
      const again = fixture({}, undefined, dir);
      again.pass(3 * DAY);
      expect(again.of("kiwi")).toMatchObject([{ status: "stalled", reason: "asked-to-stop", nextCheckAt: null }]);
      expect(again.raised()).toHaveLength(1);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  it("is not taken up by a yes given after the stop", async () => {
    const fx = await failing();
    stop(fx);
    const [one] = fx.of("kiwi");
    fx.life().authorized([one!.id], "p_ana");
    expect(fx.get(one!)).toMatchObject({ status: "stalled", reason: "asked-to-stop", nextCheckAt: null });
  });
});
