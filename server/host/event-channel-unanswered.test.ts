import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { FlowDocument } from "../../shared/event-channel.ts";
import { decide } from "../event-channels/engine.ts";
import type { BotSignal, SignalEffect } from "../event-channels/signal-contract.ts";
import { type EventChannels, openEventChannels } from "../event-channels/store.ts";
import { RoutineManager } from "../routines.ts";
import type { Message, StoreChange, TaskRecord } from "../store.ts";
import { testLines } from "../work-lines/testing/test-lines.ts";
import { createEventChannelThreads } from "./event-channel-thread.ts";
import { type ChannelNews, createEventChannelWake } from "./event-channel-wake.ts";

const MINUTE = 60_000, HOUR = 60 * MINUTE;
const plain = JSON.parse(readFileSync(new URL("../testing/fixtures/event-flows/format-1/work-orders.json", import.meta.url), "utf8")) as FlowDocument;
/** The same, and what it takes from inside. */
function flowWith({ afterMinutes = 30 as number | null, perEvent = false, idleHours = 168 } = {}): FlowDocument {
  const flow = structuredClone(plain);
  flow.nodes.find(({ type }) => type === "source")!.internal = { broke: { kind: "failed" }, ...(afterMinutes === null ? {} : { quiet: { kind: "unanswered", afterMinutes } }) };
  Object.assign(flow.nodes.find(({ id }) => id === "order")!, { idleHours, ...(perEvent ? { conversation: "per-event" } : {}) });
  return flow;
}
const WOKE: SignalEffect = { is: "woke", slot: "south-team" }, IGNORED: SignalEffect = { is: "ignored", why: "no-case" };
const cleanups: Array<() => void> = [];
beforeEach(() => { vi.useFakeTimers({ now: Date.UTC(2026, 11, 24, 12), toFake: ["Date", "setTimeout", "clearTimeout"] }); });
afterEach(() => { for (const clean of cleanups.splice(0).reverse()) clean(); vi.useRealTimers(); });

let tick = 0;
const order = (more: object = {}) => ({ event: "OrderChanged", eventId: `u${++tick}`, sentAt: "2026-12-24T12:00:00Z", order: { id: 7, status: "new", assigneeId: null, region: "north", updatedAt: "2026-12-24T12:00:00Z", ...more } });

/** The channel's file, its queue and its clock as the server has them. What the one door answers is `at.effect`. */
async function world(of = flowWith()) {
  const dir = mkdtempSync(join(tmpdir(), "dmz-unanswered-"));
  const bots = ["a", "b"].map((id) => ({ id, name: id.toUpperCase(), tasks: [] as TaskRecord[] }));
  const talk = new Map<string, Message[]>(), news: ChannelNews[] = [], listeners = new Set<(change: StoreChange) => void>(), expired: string[] = [], stoppedTurns: string[] = [], interrupted: string[] = [], requests = new Set<string>();
  const at = { channel: "", effect: WOKE, breaks: false, capped: false, paused: false, midway: undefined as (() => void) | undefined };
  const tell = (change: StoreChange) => { for (const listener of listeners) listener(change); };
  const rows = (thread: string) => talk.get(thread) ?? [];
  const store = {
    bot: (id: string) => bots.find((bot) => bot.id === id) ?? null,
    tasks: (id: string) => store.bot(id)?.tasks ?? [],
    taskByThread: (id: string, thread: string) => store.tasks(id).find((task) => task.threadId === thread),
    setTaskClosedBy: (id: string, thread: string, closedBy: TaskRecord["closedBy"]) => Object.assign(store.taskByThread(id, thread)!, { closedBy }),
    createTask(id: string, title: string, ...rest: unknown[]) {
      const task = { threadId: `${id}-${bots.flatMap((bot) => bot.tasks).length + 1}`, title, creationKey: rest.at(-1) } as unknown as TaskRecord;
      store.tasks(id).push(task);
      return task;
    },
    activePath: rows, messagesFor: rows,
    onChange(listener: (change: StoreChange) => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    patchMessage(thread: string, id: string, patch: Partial<Message>) {
      const message = Object.assign(rows(thread).find((one) => one.id === id)!, patch);
      tell({ type: "message.patch", threadId: thread, message });
      return message;
    },
  };
  const open = () => {
    const real = openEventChannels(dir), threads = createEventChannelThreads({ channels: real, store: store as never, lines: testLines() });
    const channels: EventChannels = {
      ...real, keyLost: false,
      emit: () => ({ effect: at.effect, cancelled: [] }),
      finished(run, how) { const end = real.finished(run, how); return end && { ...end, emitted: end.emitted && { effect: at.effect, cancelled: [] } }; },
      recover: (state) => real.recover(state).map((end) => ({ ...end, emitted: end.emitted && { effect: at.effect, cancelled: [] } })),
      expire(question) {
        if (at.breaks) throw new Error("palavra-sintetica");
        if (!real.expire(question)) return null;
        expired.push(question.id);
        return { effect: at.effect, cancelled: [] };
      },
    };
    let live = true;
    const routines: RoutineManager = new RoutineManager({
      file: join(dir, "routines.json"), botState: () => "ready", createTask: () => null, joinConversation: (run) => wake.threadOf(run),
      batchPrompt: (run) => wake.prompt(run), onRunChanged: (run) => { if (live) wake.runChanged(run); }, startTurn: async () => {},
      pausedText: () => (at.paused ? "The bot is paused" : null), held: () => at.paused,
      capText: () => (at.capped ? "The cap is reached" : null),
      interruptTurn: async (_bot, thread) => { interrupted.push(thread); requests.clear(); at.midway?.(); },
    });
    const wake = createEventChannelWake({ ownerLacks: () => [],
      channels, threads, check: () => undefined, tell: (one) => { news.push(one); },
      runs: { enqueueWebhook: (input) => routines.enqueueWebhook(input), cancelRun: (id, reason) => routines.cancelRun(id, reason), runById: (id) => routines.runById(id), runForThread: (thread) => routines.runForThread(thread) }, works: () => false, singleLine: () => false,
      conversation: (thread) => ({ messages: rows(thread), said: () => true }),
      members: (filling) => ("bots" in filling ? filling.bots : []), ready: () => [], botNow: () => "free", botPaused: () => at.paused,
      questions: { store: store as never, waits: (_thread, request) => requests.has(request), stopTurn: async (_bot, thread) => { stoppedTurns.push(thread); requests.clear(); } },
    });
    return { channels, threads, routines, wake, stop() { if (!live) return; live = false; wake.stop(); routines.close(); real.close(); } };
  };
  const box = open();
  cleanups.push(() => { box.stop(); rmSync(dir, { recursive: true, force: true }); });
  at.channel = box.channels.create({ flow: of, slots: { "north-team": { bots: ["a"] }, "south-team": { bots: ["b"] } }, log: true, by: "p_author" }).id;
  box.channels.newSecret(at.channel, "secret");
  box.channels.setState(at.channel, "on");
  box.wake.start();
  const send = (body: unknown) => box.wake.applied(box.channels.apply(at.channel, (known) => decide(box.channels.get(at.channel)!.flow, { body, header: () => undefined }, known)));
  const pass = async (ms = 5_000) => { await vi.advanceTimersByTimeAsync(ms); await box.routines.tick(); await vi.advanceTimersByTimeAsync(0); };
  const say = (thread: string, message: Partial<Message>) => {
    const full = { id: `m${++tick}`, at: Date.now(), role: "bot", kind: "text", ...message } as Message;
    talk.set(thread, [...rows(thread), full]);
    tell({ type: "message", threadId: thread, message: full });
    return full.id;
  };
  const card = (thread: string, request = `r${++tick}`, more: object = {}) => say(thread, { kind: "options", card: { title: "?", subtitle: "Which one?", options: [], requestId: request, requestType: "question", ...more } });
  /** The turn stops on a question, as the server tells of it: first the run, then the card. */
  const ask = (thread: string, request = `r${++tick}`) => {
    requests.add(request);
    box.routines.handleRuntimeEvent({ eventId: `q${++tick}`, provider: "fake", threadId: thread, createdAt: "", type: "request.opened", requestType: "question", requestId: request, summary: "" } as never);
    return card(thread, request);
  };
  const end = (thread: string, stopReason?: string) => { box.routines.handleRuntimeEvent({ eventId: `e${++tick}`, provider: "fake", threadId: thread, createdAt: "", type: "turn.completed", ok: stopReason === undefined, ...(stopReason ? { stopReason } : {}) }); };
  const cardOf = (thread: string, id: string) => rows(thread).find((one) => one.id === id)!.card!;
  const waiting = (thread: string) => box.channels.questions.of(thread).map(({ id }) => id);
  const statuses = () => box.routines.listRuns().map(({ status }) => status).sort();
  const restart = () => { box.stop(); requests.clear(); Object.assign(box, open()); box.wake.start(); };
  const turn = async (more: object = {}) => { send(order(more)); await pass(); };
  await turn();
  return { box, at, bots, news, store, expired, stoppedTurns, interrupted, requests, send, pass, say, card, ask, end, cardOf, waiting, statuses, restart, turn, tell, talk };
}
const told = (news: ChannelNews[], type: ChannelNews["type"]) => news.filter((one) => one.type === type);

describe("a question nobody answers", () => {
  it("that stops a turn is withdrawn at its time: the card shows it, the turn stops, one event goes in and it is no failure", async () => {
    const one = await world(), id = one.ask("a-1");
    await one.pass(30 * MINUTE - 6_000);
    expect([one.expired, one.waiting("a-1")]).toEqual([[], [id]]);
    await one.pass(10_000);
    expect([one.expired, one.waiting("a-1"), one.cardOf("a-1", id).expired]).toEqual([[id], [], true]);
    expect([one.interrupted, one.statuses(), told(one.news, "failed"), told(one.news, "unanswered")]).toEqual([["a-1"], ["cancelled"], [], []]);
  });

  it("left after a turn that ended well counts from when it was asked, and no turn is stopped", async () => {
    const one = await world(), id = one.card("a-1");
    one.end("a-1");
    await one.pass(31 * MINUTE);
    expect([one.expired, one.interrupted, one.stoppedTurns, one.statuses()]).toEqual([[id], [], [], ["completed"]]);
  });

  it("in the last words of a turn counts, also where each notice has a conversation of its own, which waits for it", async () => {
    for (const perEvent of [false, true]) {
      const one = await world(flowWith({ perEvent }));
      const reply = one.say("a-1", { text: "NEEDS INPUT: which one?" });
      one.end("a-1");
      one.store.patchMessage("a-1", reply, { kind: "options", card: { title: "?", subtitle: "which one?", options: [], requestId: "needs-input-1", requestType: "question" } });
      await one.pass(MINUTE);
      expect([one.waiting("a-1"), one.bots[0]!.tasks[0]!.closedBy], String(perEvent)).toEqual([[reply], undefined]);
      await one.turn();
      expect(one.waiting("a-1"), "a new event leaves it").toEqual([reply]);
      await one.pass(31 * MINUTE);
      expect([one.expired, one.bots[0]!.tasks[0]!.closedBy !== undefined], String(perEvent)).toEqual([[reply], perEvent]);
    }
  });

  it("comes due with another of the same turn: each makes its event once, and the turn is stopped once", async () => {
    const one = await world(), ids = [one.ask("a-1", "r-one"), one.ask("a-1", "r-two")];
    await one.pass(31 * MINUTE);
    expect([one.expired.sort(), one.interrupted, one.statuses()]).toEqual([ids.sort(), ["a-1"], ["cancelled"]]);
  });

  it("is told to the author when no rule takes it, or a limit holds it", async () => {
    for (const effect of [IGNORED, { is: "held", slot: "south-team", until: 1, why: "inside" }, { is: "refused", why: "closed" }] as SignalEffect[]) {
      const one = await world();
      one.at.effect = effect;
      one.ask("a-1");
      await one.pass(31 * MINUTE);
      expect(told(one.news, "unanswered")).toEqual([{ channel: one.at.channel, type: "unanswered", bot: "a", thread: "a-1" }]);
      expect(told(one.news, "held")).toEqual([]);
    }
  });

  it("is not one the person answered, by tap or in words, though its time comes in the same moment", async () => {
    for (const how of ["tap", "words", "unseen"] as const) {
      const one = await world(), id = one.card("a-1");
      one.end("a-1");
      if (how === "tap") one.store.patchMessage("a-1", id, { card: { ...one.cardOf("a-1", id), answered: "answer" } });
      else if (how === "words") one.say("a-1", { role: "user", text: "the blue one" });
      else { vi.setSystemTime(Date.now() + 31 * MINUTE); Object.assign(one.cardOf("a-1", id), { answered: "answer" }); }
      await one.pass(31 * MINUTE);
      expect([one.expired, one.waiting("a-1"), one.news], how).toEqual([[], [], []]);
    }
  });

  it("is found under a password asked for after it, and only questions have a time", async () => {
    const one = await world(), id = one.card("a-1");
    const password = one.say("a-1", { kind: "secret", secret: { label: "Key" } as never }), approval = one.card("a-1", "p1", { tool: "Bash", requestType: "permission" });
    one.end("a-1");
    expect(one.waiting("a-1")).toEqual([id]);
    await one.pass(31 * MINUTE);
    expect(one.expired).toEqual([id]);
    expect([one.cardOf("a-1", approval).expired, one.talk.get("a-1")!.find((row) => row.id === password)!.secret]).toEqual([undefined, { label: "Key" }]);
  });

  it("stops the turn a person started there and that waits on it", async () => {
    const one = await world();
    one.end("a-1");
    one.requests.add("r-person");
    const id = one.card("a-1", "r-person");
    await one.pass(31 * MINUTE);
    expect([one.expired, one.stoppedTurns, one.statuses()]).toEqual([[id], ["a-1"], ["completed"]]);
  });

  it("does not come due while its channel is paused, and does once after", async () => {
    const one = await world(), id = one.card("a-1");
    one.end("a-1");
    void one.box.wake.applied(one.box.channels.setState(one.at.channel, "paused"));
    await one.pass(2 * HOUR);
    expect(one.expired).toEqual([]);
    one.box.channels.setState(one.at.channel, "on");
    one.box.wake.turnedOn(one.at.channel);
    await one.pass();
    await one.pass(HOUR);
    expect(one.expired).toEqual([id]);
  });

  it("waits for the channel to be back when a pause came while its turn was being stopped", async () => {
    const one = await world(), id = one.ask("a-1");
    one.at.midway = () => { one.at.midway = undefined; one.box.channels.setState(one.at.channel, "paused"); };
    await one.pass(HOUR);
    expect([one.expired, one.waiting("a-1")]).toEqual([[], [id]]);
    one.box.channels.setState(one.at.channel, "on");
    one.box.wake.turnedOn(one.at.channel);
    await one.pass();
    expect([one.expired, one.waiting("a-1")]).toEqual([[id], []]);
  });

  it("holds its subject open past its idle time", async () => {
    const one = await world(flowWith({ afterMinutes: 48 * 60, idleHours: 24 })), id = one.card("a-1");
    one.end("a-1");
    await one.pass(47 * HOUR);
    expect(one.bots[0]!.tasks[0]!.closedBy).toBeUndefined();
    await one.pass(2 * HOUR);
    expect(one.expired).toEqual([id]);
  });

  it("keeps the time in force when it was asked", async () => {
    const one = await world(), first = one.card("a-1");
    one.end("a-1");
    await one.pass(MINUTE);
    const channel = one.box.channels.get(one.at.channel)!;
    one.box.channels.revise(channel.id, channel.revision, { flow: flowWith({ afterMinutes: 60 }), slots: channel.slots, log: true, by: "p_author" });
    await one.pass(1_000);
    const second = one.card("a-1");
    await one.pass(31 * MINUTE);
    expect(one.expired).toEqual([first]);
    await one.pass(30 * MINUTE);
    expect(one.expired).toEqual([first, second]);
  });

  it("has no time when it was asked before the channel gave one, though another after it does", async () => {
    const one = await world(flowWith({ afterMinutes: null })), channel = one.box.channels.get(one.at.channel)!;
    one.card("a-1");
    await one.pass(MINUTE);
    one.box.channels.revise(channel.id, channel.revision, { flow: flowWith(), slots: channel.slots, log: true, by: "p_author" });
    await one.pass(MINUTE);
    const after = one.card("a-1");
    expect(one.waiting("a-1")).toEqual([after]);
  });

  it("stays open, and without a time, where the channel takes no such event or stopped taking it", async () => {
    const never = await world(flowWith({ afterMinutes: null })), open = never.card("a-1");
    never.end("a-1");
    const once = await world(), left = once.card("a-1"), channel = once.box.channels.get(once.at.channel)!;
    once.end("a-1");
    once.box.channels.revise(channel.id, channel.revision, { flow: flowWith({ afterMinutes: null }), slots: channel.slots, log: true, by: "p_author" });
    for (const [one, id] of [[never, open], [once, left]] as const) {
      await one.pass(8 * 24 * HOUR);
      expect([one.expired, one.waiting("a-1"), one.cardOf("a-1", id).expired, one.cardOf("a-1", id).dismissed]).toEqual([[], [], undefined, undefined]);
    }
    expect([never.box.wake.withdraws(never.at.channel), (await world()).box.wake.withdraws("nobody")]).toEqual([false, false]);
  });
});

describe("a stop of the server", () => {
  it("before its time loses nothing, and the turn it cut does not start over once the time came", async () => {
    const one = await world(), id = one.ask("a-1");
    vi.setSystemTime(Date.now() + 31 * MINUTE);
    one.restart();
    await one.pass(0);
    expect([one.expired, one.statuses()]).toEqual([[id], ["cancelled"]]);
  });

  it("right after a card was left gives it its time at the next start, from when it was asked", async () => {
    const one = await world();
    one.end("a-1");
    one.box.stop();
    const id = one.card("a-1"), dueAt = Date.now() + 30 * MINUTE;
    vi.setSystemTime(Date.now() + 10 * MINUTE);
    one.restart();
    expect(one.box.channels.questions.of("a-1")).toMatchObject([{ id, slot: "north-team", bot: "a", dueAt }]);
  });

  it("after the card shows it, or after the turn stopped, still makes its event, once", async () => {
    for (const where of ["card", "turn"] as const) {
      const one = await world(), id = one.ask("a-1"), log = vi.spyOn(console, "error").mockImplementation(() => {});
      if (where === "card") one.at.midway = () => { one.at.midway = undefined; one.box.stop(); }; else one.at.breaks = true;
      await vi.advanceTimersByTimeAsync(30 * MINUTE);
      expect([one.expired, one.cardOf("a-1", id).expired]).toEqual([[], true]);
      expect(JSON.stringify(log.mock.calls)).not.toContain("palavra-sintetica");
      log.mockRestore();
      one.at.breaks = false;
      one.restart();
      await one.pass(MINUTE);
      await one.pass(HOUR);
      expect(one.expired, where).toEqual([id]);
    }
  });

  it("is not needed for one that could not be written: it is tried again", async () => {
    const one = await world(), id = one.card("a-1"), log = vi.spyOn(console, "error").mockImplementation(() => {});
    one.end("a-1");
    one.at.breaks = true;
    await one.pass(31 * MINUTE);
    one.at.breaks = false;
    await one.pass(MINUTE);
    log.mockRestore();
    expect(one.expired).toEqual([id]);
  });
});

describe("a question whose subject went on without it", () => {
  it("is withdrawn with no event when the subject closes or goes to another bot, and the turn it stops ends without a failure", async () => {
    for (const how of ["closed", "moved"] as const) {
      const one = await world();
      const id = how === "closed" ? one.ask("a-1") : one.card("a-1");
      if (how === "moved") one.end("a-1");
      await one.turn(how === "closed" ? { status: "closed" } : { region: "south" });
      await one.pass(HOUR);
      expect([one.expired, one.waiting("a-1"), one.cardOf("a-1", id).dismissed, one.cardOf("a-1", id).expired], how).toEqual([[], [], true, undefined]);
      expect(one.news.filter(({ type }) => type === "failed" || type === "unanswered"), how).toEqual([]);
      if (how === "closed") expect([one.interrupted, one.statuses()]).toEqual([["a-1"], ["cancelled"]]);
    }
  });

  it("is withdrawn when the bot gave the subject away in the very turn that asks", async () => {
    for (const effect of [WOKE, { is: "state", set: "closed" }] as SignalEffect[]) {
      const one = await world(), { subject } = one.box.channels.conversations.about("a-1")!;
      one.at.effect = effect;
      expect(one.box.wake.emit({ by: "bot", channel: one.at.channel, subject: subject!, thread: "a-1", run: one.box.routines.listRuns()[0]!.id, id: "call:1", type: "hand_over", fields: {} } satisfies BotSignal).effect).toEqual(effect);
      const id = one.card("a-1");
      one.end("a-1");
      await one.pass(HOUR);
      expect([one.expired, one.cardOf("a-1", id).dismissed]).toEqual([[], true]);
    }
  });

  it("is withdrawn when the next notice opens another conversation for the same subject", async () => {
    const one = await world(), id = one.card("a-1");
    one.end("a-1");
    one.store.setTaskClosedBy("a", "a-1", { botId: "a", name: "A", at: 1 });
    await one.turn();
    await one.pass(MINUTE);
    expect([one.bots[0]!.tasks.length, one.expired, one.cardOf("a-1", id).dismissed]).toEqual([2, [], true]);
  });

  it("is forgotten with its conversation", async () => {
    const one = await world();
    one.card("a-1");
    one.end("a-1");
    one.tell({ type: "thread.deleted", threadId: "a-1" });
    expect(one.waiting("a-1")).toEqual([]);
  });
});

describe("a turn that does not end well", () => {
  it("makes one event when it fails with a question open, never a second for the question", async () => {
    const one = await world(), id = one.ask("a-1");
    one.end("a-1", "refusal");
    await one.pass(HOUR);
    expect([one.statuses(), one.expired, one.cardOf("a-1", id).dismissed, one.news]).toEqual([["failed"], [], true, []]);
  });

  it("leaves no question behind when it is to be tried again, which would come due while the bot does the work over", async () => {
    const one = await world(), id = one.card("a-1");
    one.end("a-1", "overloaded");
    await vi.advanceTimersByTimeAsync(0);
    expect([one.statuses(), one.waiting("a-1"), one.cardOf("a-1", id).dismissed]).toEqual([["queued"], [], true]);
    await one.pass(2 * MINUTE);
    const again = one.card("a-1");
    await one.pass(HOUR);
    expect([one.expired, one.news]).toEqual([[again], []]);
  });

  it("cut by a restart keeps its question only until it starts over", async () => {
    const one = await world(), id = one.ask("a-1");
    one.restart();
    expect(one.waiting("a-1")).toEqual([id]);
    await one.pass(MINUTE);
    expect([one.statuses(), one.waiting("a-1")]).toEqual([["running"], []]);
    await one.pass(HOUR);
    expect([one.expired, one.cardOf("a-1", id).dismissed]).toEqual([[], true]);
  });

  it("cut by a restart takes its question along when its bot is paused before it starts over", async () => {
    const one = await world(), id = one.ask("a-1");
    one.restart();
    one.at.paused = true;
    await one.pass(MINUTE);
    expect([one.statuses(), one.waiting("a-1"), one.cardOf("a-1", id).dismissed]).toEqual([["cancelled"], [], true]);
    one.at.paused = false;
    await one.pass(MINUTE);
    const again = one.ask("a-1");
    await one.pass(HOUR);
    expect([one.expired, told(one.news, "failed")]).toEqual([[again], []]);
  });

  it("takes its question along when a person stops it, and makes no event", async () => {
    const one = await world(), id = one.ask("a-1");
    await one.box.routines.cancelRun(one.box.routines.listRuns()[0]!.id);
    await one.pass(HOUR);
    expect([one.expired, one.cardOf("a-1", id).dismissed, one.news]).toEqual([[], true, []]);
  });

  it("is told to its author unless a rule dealt with it; stopped by someone it is told, with no event", async () => {
    for (const [effect, reason, count] of [[WOKE, "refusal", 0], [IGNORED, "refusal", 1], [WOKE, "interrupted", 1]] as const) {
      const one = await world();
      one.at.effect = effect;
      one.end("a-1", reason);
      expect(told(one.news, "failed"), reason).toHaveLength(count);
    }
  });

  it("counts when the server let it go before it began, for a cap", async () => {
    const one = await world();
    one.end("a-1");
    one.at.effect = IGNORED; one.at.capped = true;
    await one.turn();
    expect([one.statuses(), told(one.news, "failed")]).toEqual([["cancelled", "completed"], [{ channel: one.at.channel, type: "failed", bot: "a" }]]);
  });

  it("waits for the clock when it is told of before", async () => {
    const one = await world(), run = one.box.routines.listRuns()[0]!;
    const news: ChannelNews[] = [], late = createEventChannelWake({ ownerLacks: () => [],
      channels: one.box.channels, threads: one.box.threads, check: () => undefined, tell: (told) => { news.push(told); }, conversation: () => ({ messages: [], said: () => false }),
      runs: { enqueueWebhook: () => ({ id: "" }), cancelRun: async () => {}, runById: () => ({ ...run, status: "failed" }), runForThread: () => null }, works: () => false, singleLine: () => false, members: () => [], ready: () => [], botNow: () => "free",
      questions: { store: { activePath: () => [], messagesFor: () => [], patchMessage: () => null, onChange: () => () => {} }, waits: () => false, stopTurn: async () => {} },
    });
    cleanups.push(() => { late.stop(); });
    one.at.effect = IGNORED;
    late.runChanged({ ...run, status: "failed" });
    expect(news).toEqual([]);
    late.start();
    expect(news).toEqual([{ channel: one.at.channel, type: "failed", bot: "a" }]);
  });

  it("is settled once the channels are ready when it failed as the server started", async () => {
    const one = await world();
    one.at.effect = IGNORED;
    // Its one new start was used up before.
    one.restart();
    await one.pass(MINUTE);
    expect(one.news).toEqual([]);
    one.restart();
    expect([one.statuses(), told(one.news, "failed")]).toEqual([["failed"], [{ channel: one.at.channel, type: "failed", bot: "a" }]]);
  });
});

it("tells the author of a limit that holds what a bot returned, and hands the answer back", async () => {
  const one = await world(), effect: SignalEffect = { is: "held", slot: "south-team", until: 9, why: "inside" };
  one.at.effect = effect;
  expect(one.box.wake.emit({ by: "bot", channel: one.at.channel, subject: "s", thread: "a-1", run: "r", id: "call:1", type: "hand_over", fields: {} })).toEqual({ effect, cancelled: [] });
  expect(one.news).toEqual([{ channel: one.at.channel, type: "held", why: "inside", count: 1 }]);
});
