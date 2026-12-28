import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { FlowDocument } from "../../shared/event-channel.ts";
import type { AutomationPause } from "../../shared/routines.ts";
import { decide } from "../event-channels/engine.ts";
import { CHANNELS_DB_FILE, openEventChannels } from "../event-channels/store.ts";
import { RoutineManager } from "../routines.ts";
import type { TaskRecord } from "../store.ts";
import type { HeardMessage } from "./event-channel-prompt.ts";
import { testLines } from "../work-lines/testing/test-lines.ts";
import { createEventChannelThreads } from "./event-channel-thread.ts";
import { type ChannelNews, createEventChannelWake } from "./event-channel-wake.ts";

const HOUR = 3_600_000, WORD = "palavra-sintetica-73";
const flow = JSON.parse(readFileSync(new URL("../testing/fixtures/event-flows/format-1/work-orders.json", import.meta.url), "utf8")) as FlowDocument;
/** The same, and a note that gives the subject back: only `open` ends a silence. */
const givenBack = structuredClone(flow);
(givenBack.nodes.find(({ id }) => id === "rules") as unknown as { cases: unknown[] }).cases.unshift({ port: "back", when: [{ field: "note", is: "equals", value: "voltar" }] });
givenBack.nodes.push({ id: "again", type: "state", set: "open" } as never);
givenBack.links.push(["rules.back", "again"]);
/** The same, and what comes for a busy subject waits its turn. */
const waits = structuredClone(flow);
Object.assign(waits.nodes.find(({ type }) => type === "subject")!, { onBusy: "wait" });
const cleanups: Array<() => void> = [];
beforeEach(() => { vi.useFakeTimers({ now: Date.UTC(2026, 11, 22, 12), toFake: ["Date", "setTimeout", "clearTimeout"] }); });
afterEach(() => { for (const clean of cleanups.splice(0).reverse()) clean(); vi.useRealTimers(); });

let tick = 0;
const order = (more: object = {}) => ({ event: "OrderChanged", eventId: `w${++tick}`, sentAt: "2026-12-22T12:00:00Z", order: { id: 7, status: "new", assigneeId: null, region: "north", updatedAt: "2026-12-22T12:00:00Z", ...more } });
const note = (text = WORD) => ({ event: "NoteAdded", eventId: `w${++tick}`, sentAt: "2026-12-22T12:00:00Z", note: { text, createdAt: "2026-12-22T12:00:00Z", order: { id: 7, status: "new", assigneeId: null, region: "north" } } });

/** The channel's file, its queue and its clock as the server has them; only the engine and the conversations are fake. */
function world({ started = true, of = flow, singleLine = false } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "dmz-channel-wake-"));
  const bots = ["a", "b"].map((id) => ({ id, name: id.toUpperCase(), tasks: [] as TaskRecord[] }));
  const talk = new Map<string, HeardMessage[]>(), turns: { bot: string; thread: string; prompt: string }[] = [], news: ChannelNews[] = [];
  const at = { refuses: undefined as AutomationPause | undefined, full: false, noPlace: false, busy: false, talking: new Set<string>(), paused: new Set<string>(), channel: "" };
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
  };
  // A file of its own, which a restart keeps.
  const lines = testLines();
  const open = () => {
    const channels = openEventChannels(dir), threads = createEventChannelThreads({ channels, store: store as never, lines });
    let live = true;
    const routines: RoutineManager = new RoutineManager({
      file: join(dir, "routines.json"), botState: (_id, beside) => (at.busy && !beside ? "busy" : "ready"), pausedText: (id) => (at.paused.has(id) ? "paused" : null), held: (id) => at.paused.has(id), createTask: () => null, joinConversation: (run, beside) => wake.threadOf(run, beside), conversationOver: (run) => wake.conversationOver(run), subjectWork: (run) => wake.subjectWork(run),
      batchPrompt: (run) => wake.prompt(run), onRunChanged: (run) => { if (live) wake.runChanged(run); },
      startTurn: async (bot, thread, prompt) => { if (at.noPlace) throw Object.assign(new Error("no place"), { code: "thread_limit" }); turns.push({ bot, thread, prompt }); talk.set(thread, [...talk.get(thread) ?? [], { role: "user", kind: "text", text: prompt }]); },
    });
    const wake = createEventChannelWake({ ownerLacks: () => [],
      channels, threads, check: () => { if (at.refuses) wake.source.pause(at.channel, at.refuses); return at.refuses; }, tell: (one) => { news.push(one); },
      runs: {
        enqueueWebhook: (input) => { if (at.full) throw Object.assign(new Error("full"), { status: 429 }); return routines.enqueueWebhook(input); },
        cancelRun: (id, reason) => routines.cancelRun(id, reason), runById: (id) => routines.runById(id), runForThread: (thread) => routines.runForThread(thread),
      },
      singleLine: () => singleLine, works: (_bot, thread) => at.talking.has(thread),
      conversation: (thread) => ({ messages: talk.get(thread) ?? [], said: () => true }),
      members: (filling) => ("bots" in filling ? filling.bots : []), ready: (channel) => ["north-team", "south-team"].filter((slot) => !channel.slots[slot]).map((slot) => ({ code: "slot-empty" as const, slot })), botNow: (id) => (at.paused.has(id) ? "off" : "free"), botPaused: (id) => at.paused.has(id),
      questions: { store: { activePath: () => [], messagesFor: () => [], patchMessage: () => null, onChange: () => () => {} }, waits: () => false, stopTurn: async () => {} },
    });
    return { channels, threads, routines, wake, stop() { if (!live) return; live = false; wake.stop(); routines.close(); channels.close(); } };
  };
  const box = open();
  cleanups.push(() => { box.stop(); rmSync(dir, { recursive: true, force: true }); });
  at.channel = box.channels.create({ flow: of, slots: { "north-team": { bots: ["a"] }, "south-team": { bots: ["b"] } }, log: true, by: "p_author" }).id;
  box.channels.newSecret(at.channel, "secret");
  box.channels.setState(at.channel, "on");
  if (started) box.wake.start();
  const send = (body: unknown) => box.wake.applied(box.channels.apply(at.channel, (known) => decide(box.channels.get(at.channel)!.flow, { body, header: () => undefined }, known)));
  const pass = async (ms = 5_000) => { await vi.advanceTimersByTimeAsync(ms); await box.routines.tick(); };
  const end = (thread: string, ok = true) => { box.routines.handleRuntimeEvent({ eventId: `e${++tick}`, provider: "fake", threadId: thread, createdAt: "", type: "turn.completed", ok, ...(ok ? {} : { stopReason: "refusal" }) }); };
  const left = () => { const raw = new DatabaseSync(join(dir, CHANNELS_DB_FILE), { readOnly: true }); const { n } = raw.prepare("SELECT count(*) AS n FROM batches").get() as { n: number }; raw.close(); return n; };
  const files = () => readdirSync(dir).map((file) => readFileSync(join(dir, file)).toString("latin1")).join("");
  const restart = () => { box.stop(); Object.assign(box, open()); };
  return { lines, dir, box, at, bots, turns, talk, news, send, pass, end, left, files, restart };
}

describe("a notice of an entry channel", () => {
  it("starts one turn by itself when the wait is over, in the subject's conversation", async () => {
    const one = world();
    one.send(order());
    one.send(note());
    await one.pass(3_000);
    expect(one.turns).toEqual([]);
    await one.pass();
    expect(one.turns).toMatchObject([{ bot: "a", prompt: expect.stringContaining(WORD) }]);
    expect(one.bots[0]!.tasks).toHaveLength(1);
  });

  it("waits for the subject's turn to end, and then goes to the same conversation without the instructions", async () => {
    const one = world();
    one.send(order());
    await one.pass();
    one.send(note());
    await one.pass();
    expect(one.turns).toHaveLength(1);
    one.end(one.turns[0]!.thread);
    await one.pass();
    expect(one.turns[1]).toMatchObject({ thread: one.turns[0]!.thread });
    const rules = "Leia a ordem e diga o próximo passo.";
    expect(one.turns.map(({ prompt }) => prompt.includes(rules))).toEqual([true, false]);
  });

  it.each([["all its work before is done", "done"], ["someone cancelled it", "cancelled"]] as const)("goes to the next session of its line when it found no place and %s meanwhile", async (_why, outcome) => {
    const one = world({ singleLine: true });
    one.send(order());
    await one.pass();
    const { thread } = one.turns[0]!, { threads, routines } = one.box, closed = () => one.bots[0]!.tasks.map((task) => Boolean(task.closedBy));
    one.end(thread);
    one.send(note());
    one.at.noPlace = true;
    await one.pass();
    expect(routines.runForThread(thread)).toMatchObject({ status: "queued", retryAt: expect.any(Number) });
    if (outcome === "done") threads.workDone(thread, "done"); else threads.cancel(thread);
    expect(closed()).toEqual([true]);
    one.at.noPlace = false;
    await one.pass(60_000);
    expect(one.turns).toHaveLength(2);
    expect(one.turns[1]!.thread).not.toBe(thread);
    expect(one.turns[1]!.prompt).toContain(WORD);
    expect(closed()).toEqual([true, false]);
    expect(one.lines.registry()!.sessionsOf(one.lines.registry()!.lineOfThread(thread)!.id).map((session) => [session.thread, session.outcome])).toEqual([[thread, outcome], [one.turns[1]!.thread, null]]);
  });

  it("goes back to the conversation it was to be in while that goes on, or while the single line is off", async () => {
    for (const singleLine of [true, false]) {
      const one = world({ singleLine });
      one.send(order());
      await one.pass();
      const { thread } = one.turns[0]!;
      one.end(thread);
      one.send(note());
      one.at.noPlace = true;
      await one.pass();
      if (!singleLine) one.box.threads.workDone(thread, "done");
      one.at.noPlace = false;
      await one.pass(60_000);
      expect(one.turns.map((turn) => turn.thread)).toEqual([thread, thread]);
    }
  });

  it("leaves nothing of the event in a file once its turn ended, well or not", async () => {
    const one = world();
    for (const ok of [true, false]) {
      one.send(note());
      await one.pass();
      expect([one.left(), one.files().includes(WORD)]).toEqual([1, false]);
      one.end(one.turns.at(-1)!.thread, ok);
      expect(one.left()).toBe(0);
    }
    one.box.routines.close();
    expect(one.files()).not.toContain(WORD);
  });

  it("does not start once a person takes the subject over, though it was in the queue", async () => {
    const one = world();
    one.send(order());
    await one.pass();
    one.send(note());
    await one.pass();
    one.send(order({ assigneeId: "9" }));
    one.end("a-1");
    await one.pass();
    expect([one.turns.length, one.left()]).toEqual([1, 0]);
    expect(one.box.routines.listRuns().map(({ status }) => status).sort()).toEqual(["cancelled", "completed"]);
  });

  it("is said again whole when its first start fails, and only then leaves the file", async () => {
    const one = world();
    one.box.channels.setState(one.at.channel, "paused");
    one.send(order());
    one.box.channels.setState(one.at.channel, "on");
    one.send(note());
    await one.pass();
    one.box.routines.handleRuntimeEvent({ eventId: "crash", provider: "fake", threadId: "a-1", createdAt: "", type: "turn.completed", ok: false });
    expect(one.left()).toBe(1);
    await one.pass(20_000);
    expect(one.turns).toHaveLength(2);
    expect(one.turns[1]!.prompt.startsWith(`${one.turns[0]!.prompt}\n\n`)).toBe(true);
    one.end("a-1");
    expect(one.left()).toBe(0);
  });

  it("goes to the new destination alone when that changes while it waits in the queue", async () => {
    const one = world();
    one.send(order());
    await one.pass();
    one.send(order());
    await one.pass();
    one.send(order({ region: "south" }));
    one.end("a-1");
    await one.pass();
    expect(one.turns.map(({ bot }) => bot)).toEqual(["a", "b"]);
    one.end("b-2");
    expect(one.left()).toBe(0);
  });
});

describe("a notice of a subject whose conversation is in the middle of a turn", () => {
  const working = async (of = flow, singleLine = true) => {
    const one = world({ of, singleLine });
    one.send(order());
    await one.pass();
    return { ...one, main: one.turns[0]!.thread, closed: (thread: string) => Boolean(one.bots[0]!.tasks.find((task) => task.threadId === thread)!.closedBy) };
  };
  const threads = ({ turns }: Awaited<ReturnType<typeof working>>) => turns.map(({ thread }) => thread);

  it("is answered at once in a session beside it, told how the other stands, though the bot is full", async () => {
    const one = await working();
    one.at.busy = true;
    one.send(note());
    await one.pass();
    expect(one.turns).toHaveLength(2);
    expect(one.turns[1]!.thread).not.toBe(one.main);
    expect(one.turns[1]!.prompt).toContain("Another session of this same line of work is in the middle of a turn");
    expect(one.turns[1]!.prompt).toContain(WORD);
    one.end(one.turns[1]!.thread);
    await one.pass();
    expect([one.closed(one.turns[1]!.thread), one.closed(one.main), one.box.routines.isActiveThread(one.main)]).toEqual([true, false, true]);
  });

  it.each([["the channel says so", waits, true], ["the single line is off, whatever the channel says", flow, false]])("waits its turn where %s", async (_why, of, singleLine) => {
    const one = await working(of, singleLine);
    one.send(note());
    await one.pass(60_000);
    expect([one.turns.length, one.bots[0]!.tasks.length]).toEqual([1, 1]);
    one.end(one.main);
    await one.pass();
    expect(threads(one)).toEqual([one.main, one.main]);
    expect(one.turns[1]!.prompt).not.toContain("Another session of this same line");
    expect(one.files()).not.toContain('"beside"');
  });

  it("joins the one session beside it, which stays for the notices behind and ends with the last", async () => {
    const one = await working();
    one.send(note("first"));
    await one.pass();
    one.send(note("second"));
    await one.pass();
    expect(one.turns).toHaveLength(2);
    const beside = one.turns[1]!.thread;
    one.end(beside);
    await one.pass();
    expect(threads(one)).toEqual([one.main, beside, beside]);
    expect(one.turns[2]!.prompt).toContain("second");
    one.end(beside);
    await one.pass();
    expect([one.closed(beside), one.bots[0]!.tasks.length]).toEqual([true, 2]);
  });

  it("goes to the subject's own conversation once that is free, while the session beside still answers", async () => {
    const one = await working();
    one.send(note("first"));
    await one.pass();
    one.send(note("second"));
    await one.pass();
    one.end(one.main);
    await one.pass();
    const beside = one.turns[1]!.thread;
    expect(threads(one)).toEqual([one.main, beside, one.main]);
    one.end(beside);
    await one.pass();
    expect(one.closed(beside)).toBe(true);
  });

  it("leaves no session beside open when what waited for it went to the subject's own conversation, or never started", async () => {
    const one = await working();
    one.send(note("first"));
    await one.pass();
    one.send(note("second"));
    await one.pass();
    const beside = one.turns[1]!.thread;
    // Both end before the queue looks again.
    one.end(beside);
    one.end(one.main);
    await one.pass();
    expect(threads(one)).toEqual([one.main, beside, one.main]);
    expect([one.closed(beside), one.closed(one.main)]).toEqual([true, false]);
    const other = await working();
    other.send(note("first"));
    await other.pass();
    other.send(note("second"));
    await other.pass();
    const queued = other.box.routines.listRuns().find(({ status }) => status === "queued")!;
    other.end(other.turns[1]!.thread);
    await other.box.routines.cancelRun(queued.id, "stopped");
    await other.pass();
    expect(other.closed(other.turns[1]!.thread)).toBe(true);
  });

  it("is beside a turn a person started there too, and beside one that waits on a person", async () => {
    const one = await working();
    one.end(one.main);
    one.at.talking.add(one.main);
    one.send(note());
    await one.pass();
    expect(one.turns).toHaveLength(2);
    expect(one.turns[1]!.thread).not.toBe(one.main);
    const two = await working();
    two.box.routines.handleRuntimeEvent({ eventId: "asks", provider: "fake", threadId: two.main, createdAt: "", type: "request.opened", requestId: "r1", requestType: "permission", tool: "Bash", summary: "" } as never);
    two.send(note());
    await two.pass();
    expect(two.turns).toHaveLength(2);
  });

  it("is tried again in the same session after a crash, also after a restart", async () => {
    const one = await working();
    one.send(note());
    await one.pass();
    const beside = one.turns[1]!.thread;
    one.box.routines.handleRuntimeEvent({ eventId: "crash", provider: "fake", threadId: beside, createdAt: "", type: "turn.completed", ok: false });
    await one.pass(60_000);
    expect(threads(one)).toEqual([one.main, beside, beside]);
    one.restart();
    one.box.wake.start();
    await one.pass(60_000);
    expect(new Set(threads(one))).toEqual(new Set([one.main, beside]));
    expect(one.bots[0]!.tasks).toHaveLength(2);
  });

  it("leaves no session beside open after a stop that came between its turn and the next notice", async () => {
    const one = await working();
    one.send(note("first"));
    await one.pass();
    one.send(note("second"));
    await one.pass();
    const beside = one.turns[1]!.thread;
    one.end(beside);
    one.end(one.main);
    one.restart();
    one.box.wake.start();
    for (let round = 0; round < 4; round++) { await one.pass(60_000); for (const { threadId, status } of one.box.routines.listRuns()) if (threadId && status === "running") one.end(threadId); }
    await one.pass();
    expect(one.turns.some(({ prompt }) => prompt.includes("second"))).toBe(true);
    expect([one.closed(beside), one.closed(one.main), one.left()]).toEqual([true, false, 0]);
  });

  it("waits while the turn at work is another bot's, which passed the subject on", async () => {
    const one = await working();
    one.box.wake.start();
    const ref = one.box.routines.listRuns()[0]!.subjectRef!;
    one.box.channels.conversations.end(one.main);
    expect(one.box.wake.subjectWork({ ...one.box.routines.listRuns()[0]!, subjectRef: ref, botId: "b" })).toBeNull();
    one.send(note());
    await one.pass();
    expect(one.turns).toHaveLength(1);
  });
});

describe("a paused bot alone in its slot", () => {
  it("keeps a notice the queue lets go of after a restart, before the channels began", async () => {
    const one = world();
    one.at.busy = true;
    one.send(order());
    await one.pass();
    expect([one.turns.length, one.left()]).toEqual([0, 1]);
    one.restart();
    one.at.paused.add("a");
    one.at.busy = false;
    await one.box.routines.tick();
    one.box.wake.start();
    expect(one.left()).toBe(1);
    one.at.paused.clear();
    await one.pass(20_000);
    expect(one.turns).toMatchObject([{ bot: "a", prompt: expect.stringContaining("7") }]);
  });

  it("gets what came meanwhile once it is resumed, and its author hears of no failure", async () => {
    const one = world();
    one.at.paused.add("a");
    one.send(note());
    await one.pass();
    expect([one.turns, one.left(), one.box.routines.listRuns()]).toEqual([[], 1, []]);
    one.at.paused.clear();
    await one.pass(20_000);
    expect(one.turns).toMatchObject([{ bot: "a", prompt: expect.stringContaining(WORD) }]);
    expect(one.news).toEqual([]);
  });

  it("keeps a notice that was already in the queue when the pause came", async () => {
    const one = world();
    one.at.busy = true;
    one.send(note());
    await one.pass();
    expect([one.turns.length, one.left()]).toEqual([0, 1]);
    one.at.paused.add("a");
    one.at.busy = false;
    await one.pass();
    expect([one.turns.length, one.left()]).toEqual([0, 1]);
    one.at.paused.clear();
    await one.pass(20_000);
    expect(one.turns).toMatchObject([{ bot: "a", prompt: expect.stringContaining(WORD) }]);
    expect(one.news).toEqual([]);
    one.end(one.turns[0]!.thread);
    expect(one.left()).toBe(0);
  });

  const failFirstStart = (one: ReturnType<typeof world>) =>
    one.box.routines.handleRuntimeEvent({ eventId: "crash", provider: "fake", threadId: one.turns[0]!.thread, createdAt: "", type: "turn.completed", ok: false });

  it("keeps a notice whose turn is to be tried again when the pause comes", async () => {
    const one = world();
    one.send(note());
    await one.pass();
    failFirstStart(one);
    one.at.paused.add("a");
    await one.pass(60_000);
    expect([one.turns.length, one.left(), one.news]).toEqual([1, 1, []]);
    one.at.paused.clear();
    await one.pass(20_000);
    expect(one.turns).toHaveLength(2);
    expect(one.turns[1]).toMatchObject({ bot: "a", thread: one.turns[0]!.thread, prompt: expect.stringContaining(WORD) });
    expect(one.news).toEqual([]);
    one.end(one.turns[1]!.thread);
    expect(one.left()).toBe(0);
  });

  it("gets what came after the pause, too, behind the notice it was trying again", async () => {
    const one = world();
    one.send(note("primeiro"));
    await one.pass();
    one.send(note("segundo"));
    await one.pass();
    failFirstStart(one);
    one.at.paused.add("a");
    await one.pass(60_000);
    one.send(note("terceiro"));
    await one.pass();
    one.at.paused.clear();
    await one.pass(20_000);
    one.end(one.turns.at(-1)!.thread);
    await one.pass(20_000);
    one.end(one.turns.at(-1)!.thread);
    const heard = one.turns.slice(1).map(({ prompt }) => ["primeiro", "segundo", "terceiro"].filter((word) => prompt.includes(word)));
    expect(heard).toEqual([["primeiro"], ["segundo", "terceiro"]]);
    expect([one.left(), one.news]).toEqual([0, []]);
  });

  const LOOK = "Read where this stands now";
  /** A subject woken for what a pause of the channel kept from it, whose turn is to be tried again when its bot is paused. */
  const wokenThenPaused = async () => {
    const one = world();
    one.send(order());
    await one.pass();
    one.end("a-1");
    one.box.wake.source.pause(one.at.channel, "author-inactive");
    one.send(order());
    one.box.wake.source.resume(one.at.channel);
    await one.pass();
    expect(one.turns).toHaveLength(2);
    expect(one.turns[1]!.prompt).toContain(LOOK);
    one.news.length = 0;
    failFirstStart(one);
    one.at.paused.add("a");
    await one.pass(60_000);
    expect([one.turns.length, one.left()]).toEqual([2, 1]);
    return one;
  };

  it("still hears, at the second try, of what an earlier pause kept from it", async () => {
    const one = await wokenThenPaused();
    one.at.paused.clear();
    await one.pass(20_000);
    expect(one.turns).toHaveLength(3);
    expect(one.turns[2]!.prompt).toContain(LOOK);
    expect(one.turns[2]!.prompt).toContain("1 notice about this did not reach you");
    one.end("a-1");
    expect([one.left(), one.news]).toEqual([0, []]);
  });

  it("is woken for it, too, when the channel is paused again while the second try waits", async () => {
    const one = await wokenThenPaused();
    one.box.wake.source.pause(one.at.channel, "author-inactive");
    expect(one.box.channels.missed(one.at.channel)).toMatchObject([{ count: 1 }]);
    one.at.paused.clear();
    one.box.wake.source.resume(one.at.channel);
    await one.pass(20_000);
    expect(one.turns).toHaveLength(3);
    expect(one.turns[2]!.prompt).toContain(LOOK);
  });

  it("leaves no conversation open behind a second try, where each notice has its own", async () => {
    const perEvent = structuredClone(flow);
    Object.assign(perEvent.nodes.find(({ id }) => id === "order")!, { conversation: "per-event" });
    const one = world({ of: perEvent });
    one.send(note());
    await one.pass();
    failFirstStart(one);
    one.at.paused.add("a");
    await one.pass(60_000);
    expect(one.bots[0]!.tasks.map(({ closedBy }) => closedBy !== undefined)).toEqual([true]);
    one.at.paused.clear();
    await one.pass(20_000);
    expect(one.turns).toHaveLength(2);
    expect(one.turns[1]!.prompt).toContain(WORD);
    expect(one.turns[1]!.prompt).toContain("Leia a ordem e diga o próximo passo.");
    expect(one.box.channels.conversations.about(one.turns[1]!.thread)).toMatchObject({ channel: one.at.channel });
    one.end(one.turns[1]!.thread);
    await one.pass();
    expect([one.left(), one.news, one.bots[0]!.tasks.map(({ closedBy }) => closedBy !== undefined)]).toEqual([0, [], [true, true]]);
  });
});

describe("a stop of the server", () => {
  it("sends again what was let go and not queued, and starts it once", async () => {
    const one = world();
    one.at.full = true;
    one.send(order());
    await one.pass();
    one.at.full = false;
    one.restart();
    one.box.wake.start();
    await one.pass(0);
    expect(one.turns).toHaveLength(1);
  });

  it("starts a run saved right before it, though its batch was not told of it", async () => {
    const one = world();
    one.send(order());
    vi.setSystemTime(Date.now() + 5_000);
    const [batch] = one.box.channels.due().ready;
    one.box.routines.enqueueWebhook({ webhookId: one.at.channel, webhookName: "x", botId: "a", runOn: "computer", receivedAt: 0, deliveryId: `${batch!.id}.${batch!.round}`, batchRef: batch!.id, subjectRef: batch!.subject! });
    one.restart();
    await one.box.routines.tick();
    expect(one.turns).toHaveLength(1);
    one.box.wake.start();
    await one.pass();
    expect(one.turns).toHaveLength(1);
    one.end("a-1");
    expect([one.box.routines.listRuns().map(({ status }) => status), one.left()]).toEqual([["completed"], 0]);
  });

  it("leaves no batch whose run ended while the file was closed", async () => {
    const one = world();
    one.send(order());
    await one.pass();
    one.box.wake.runChanged = () => {};
    one.end("a-1");
    expect(one.left()).toBe(1);
    one.restart();
    one.box.wake.start();
    expect(one.left()).toBe(0);
  });
});

describe("a queue that takes no more", () => {
  it("is asked again, and the notice is not lost", async () => {
    const one = world(), log = vi.spyOn(console, "error").mockImplementation(() => {});
    one.at.full = true;
    one.send(note());
    await one.pass();
    expect(one.turns).toEqual([]);
    one.at.full = false;
    await one.pass(60_000);
    expect(one.turns).toHaveLength(1);
    expect(JSON.stringify(log.mock.calls)).not.toContain(WORD);
    log.mockRestore();
  });

  it("sends it to the new destination alone, when that changed meanwhile", async () => {
    const one = world(), log = vi.spyOn(console, "error").mockImplementation(() => {});
    one.at.full = true;
    one.send(order());
    await one.pass();
    one.send(order({ region: "south" }));
    one.at.full = false;
    await one.pass(120_000);
    log.mockRestore();
    expect(one.turns.map(({ bot }) => bot)).toEqual(["b"]);
    one.end("b-1");
    await one.pass();
    expect([one.left(), one.bots[0]!.tasks, one.box.routines.listRuns().map(({ status }) => status).sort()]).toEqual([0, [], ["cancelled", "completed"]]);
  });
});

describe("a subject a person took and gave back", () => {
  const talked = async () => {
    const one = world({ of: givenBack });
    one.send(order());
    await one.pass();
    one.end("a-1");
    return one;
  };

  it("tells the bot what did not reach it, and asks it to look again, once", async () => {
    const one = await talked();
    one.send(order({ assigneeId: "9" }));
    one.send(note("o cliente pagou"));
    one.send(note("trocou o endereço"));
    one.send(note("voltar"));
    await one.pass();
    expect(one.turns).toHaveLength(1);
    one.send(note("e agora?"));
    await one.pass();
    expect(one.turns).toHaveLength(2);
    expect(one.turns[1]).toMatchObject({ thread: "a-1", prompt: expect.stringContaining("Read where this stands now") });
    expect(one.turns[1]!.prompt).toContain("2 notices about this did not reach you");
    expect(one.turns[1]!.prompt).not.toMatch(/pagou|endereço/);
    one.end("a-1");
    one.send(note("obrigado"));
    await one.pass();
    expect(one.turns[2]!.prompt).not.toMatch(/Read where this stands now|did not reach you/);
  });

  it("is asked to look again though nothing came meanwhile", async () => {
    const one = await talked();
    one.send(order({ assigneeId: "9" }));
    one.send(note("voltar"));
    one.send(note("e agora?"));
    await one.pass();
    expect(one.turns[1]!.prompt).toContain("Read where this stands now");
    expect(one.turns[1]!.prompt).toMatch(/silenced at 2026-12-22T/);
  });
});

describe("the author of a channel", () => {
  it("is checked before each notice: without authority the channel pauses and the notice is counted", async () => {
    const one = world();
    one.send(order());
    one.at.refuses = "author-inactive";
    await one.pass();
    expect(one.turns).toEqual([]);
    expect(one.box.channels.get(one.at.channel)).toMatchObject({ state: "paused", pausedReason: "author-inactive" });
    expect(one.box.channels.missed(one.at.channel)).toMatchObject([{ count: 1 }]);
    expect(one.box.wake.source.list()).toMatchObject([{ id: one.at.channel, createdBy: "p_author", botIds: ["a", "b"], enabled: false, pausedReason: "author-inactive" }]);
  });

  it("may again: each subject in conversation is woken once, and the author hears how many were not", async () => {
    const one = world();
    one.send(order());
    await one.pass();
    one.end("a-1");
    one.box.wake.source.pause(one.at.channel, "author-inactive");
    one.send(order());
    one.send(order({ id: 8 }));
    one.box.wake.source.resume(one.at.channel);
    await one.pass();
    expect(one.turns).toHaveLength(2);
    expect(one.turns[1]).toMatchObject({ thread: "a-1", prompt: expect.stringContaining("Read where this stands now") });
    expect(one.news).toContainEqual({ channel: one.at.channel, type: "missed", woken: 1, left: 1 });
  });

  it("is known to the server with whether its words wait for its author", () => {
    const { box, at } = world(), { flow, slots, log, revision } = box.channels.get(at.channel)!;
    expect(box.wake.source.list()[0]).not.toHaveProperty("unconfirmed");
    box.channels.revise(at.channel, revision, { flow, slots, log, by: "p_author", unconfirmed: true });
    expect(box.wake.source.list()).toMatchObject([{ unconfirmed: true, updatedAt: revision + 1 }]);
  });

  it("does not turn on again what a person paused, or what only watches", () => {
    const { box, at } = world();
    box.channels.setState(at.channel, "paused", "person");
    expect(box.wake.source.list()).toMatchObject([{ enabled: false, pausedReason: undefined }]);
    box.channels.setState(at.channel, "watching");
    expect(box.wake.source.list()).toMatchObject([{ enabled: false, pausedReason: undefined }]);
  });

  it("hears once of all that a limit holds in one pass", async () => {
    const one = world();
    for (let id = 1; id <= 23; id++) one.send(order({ id }));
    await one.pass();
    expect(one.news).toEqual([{ channel: one.at.channel, type: "held", why: "per-minute", count: 3 }]);
  });
});

describe("a turn that waits on a person", () => {
  const ask = (one: ReturnType<typeof world>, type: "request.opened" | "request.resolved") => one.box.routines.handleRuntimeEvent({
    eventId: `q${++tick}`, provider: "fake", threadId: "a-1", createdAt: "", requestId: "r1", ...(type === "request.opened" ? { type, requestType: "permission", tool: "mcp__orders__save", summary: WORD } : { type, behavior: "allow" }),
  } as never);
  const stalled = (one: ReturnType<typeof world>) => one.news.filter(({ type }) => type === "stalled");

  it("is told to the author when it fails, once, and never when it ends well or is cancelled", async () => {
    const one = world(), failed = () => one.news.filter(({ type }) => type === "failed");
    one.send(order());
    await one.pass();
    one.end("a-1");
    one.send(note());
    await one.pass();
    one.end("a-1", false);
    const told = [{ channel: one.at.channel, type: "failed", bot: "a" }];
    expect(failed()).toEqual(told);
    const run = one.box.routines.listRuns().find(({ status }) => status === "failed")!;
    one.box.wake.runChanged(run);
    expect(failed()).toEqual(told);
    one.send(order());
    await one.pass();
    one.box.channels.setState(one.at.channel, "paused");
    await one.pass(HOUR);
    expect(failed()).toEqual(told);
  });

  it("is told to the author once, after five minutes, with nothing it asked", async () => {
    const one = world();
    one.send(order());
    await one.pass();
    ask(one, "request.opened");
    await one.pass(4 * 60_000);
    expect(stalled(one)).toEqual([]);
    await one.pass(2 * 60_000);
    await one.pass(HOUR);
    expect(stalled(one)).toEqual([{ channel: one.at.channel, type: "stalled", bot: "a", thread: "a-1", tool: "orders: save" }]);
  });

  it("is not when the answer comes in time, or the run ends", async () => {
    for (const leaves of ["request.resolved", "end"] as const) {
      const one = world();
      one.send(order());
      await one.pass();
      ask(one, "request.opened");
      await one.pass(60_000);
      if (leaves === "end") one.end("a-1"); else ask(one, leaves);
      await one.pass(HOUR);
      expect(stalled(one)).toEqual([]);
    }
  });
});

describe("the clock", () => {
  it("wakes nobody before it is started: a pause at the start may come first", async () => {
    const one = world({ started: false });
    one.send(order());
    one.box.wake.source.pause(one.at.channel, "author-inactive");
    one.box.wake.source.resume(one.at.channel);
    one.send(order({ id: 8 }));
    await vi.advanceTimersByTimeAsync(60_000);
    expect(one.box.routines.listRuns()).toEqual([]);
    one.box.wake.start();
    await one.pass();
    expect(one.turns).toHaveLength(1);
  });

  it("closes the idle subjects' conversations by itself", async () => {
    const one = world();
    one.send(order());
    await one.pass();
    one.end("a-1");
    await one.pass(15 * 24 * HOUR);
    expect(one.bots[0]!.tasks[0]!.closedBy).toBeDefined();
  });

  it("stops when told to", async () => {
    const one = world();
    one.send(order());
    one.box.wake.stop();
    await one.pass(60_000);
    expect(one.turns).toEqual([]);
  });
});

describe("a deleted bot", () => {
  it("leaves the destinations, and a channel on with nobody in one stops as one that lacks what it needs", async () => {
    const one = world();
    one.send(order());
    one.box.wake.botGone("a");
    await one.pass();
    expect(one.box.channels.get(one.at.channel)).toMatchObject({ state: "paused", pausedReason: "not-ready", author: "p_author", slots: { "south-team": { bots: ["b"] } } });
    expect(one.box.channels.get(one.at.channel)!.slots).not.toHaveProperty("north-team");
    expect(one.news).toContainEqual({ channel: one.at.channel, type: "not-ready" });
    expect(one.turns).toEqual([]);
    expect(one.left()).toBe(0);
  });

  it("keeps the channel on while somebody still fills each destination", async () => {
    const one = world();
    const { flow: saved, revision } = one.box.channels.get(one.at.channel)!;
    one.box.channels.revise(one.at.channel, revision, { flow: saved, slots: { "north-team": { bots: ["a", "b"] }, "south-team": { bots: ["b"] } }, log: true, by: "p_author" });
    one.send(order());
    one.box.wake.botGone("a");
    await one.pass();
    expect(one.box.channels.get(one.at.channel)).toMatchObject({ state: "on", slots: { "north-team": { bots: ["b"] } } });
    expect(one.turns).toMatchObject([{ bot: "b" }]);
    expect(one.news).not.toContainEqual(expect.objectContaining({ type: "not-ready" }));
  });
});
