import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { FlowDocument } from "../../shared/event-channel.ts";
import type { SlotFilling } from "../../shared/event-channel-edits.ts";
import { decide } from "../event-channels/engine.ts";
import { openEventChannels } from "../event-channels/store.ts";
import { RoutineManager } from "../routines.ts";
import type { TaskRecord } from "../store.ts";
import { testLines } from "../work-lines/testing/test-lines.ts";
import { createEventChannelThreads } from "./event-channel-thread.ts";
import { createEventChannelWake, type EventChannelWakeDeps } from "./event-channel-wake.ts";

const MINUTE = 60_000, WORD = "palavra-sintetica-73", MAX_WAITING = 100;
const flow = JSON.parse(readFileSync(new URL("../testing/fixtures/event-flows/format-1/work-orders.json", import.meta.url), "utf8")) as FlowDocument;
const cleanups: Array<() => void> = [];
beforeEach(() => { vi.useFakeTimers({ now: Date.UTC(2026, 11, 22, 12), toFake: ["Date", "setTimeout", "clearTimeout"] }); vi.spyOn(console, "error").mockImplementation(() => {}); });
afterEach(() => { for (const clean of cleanups.splice(0).reverse()) clean(); vi.restoreAllMocks(); vi.useRealTimers(); });

let tick = 0;
const note = (id: number, more: object = {}) => ({ event: "NoteAdded", eventId: `g${++tick}`, sentAt: "2026-12-22T12:00:00Z", note: { text: WORD, createdAt: "2026-12-22T12:00:00Z", order: { id, status: "new", assigneeId: null, region: "north", ...more } } });

/** The channel's file, its queue and its clock as the server has them; the bots, their engine and who is in the team are
 * the test's. `now`: what each bot could do with a turn; "off" is paused, deleted or out of the author's reach. */
function world(filling: SlotFilling = { unit: "sales" }, options: object = {}, south: SlotFilling = { bots: ["c"] }) {
  const dir = mkdtempSync(join(tmpdir(), "dmz-channel-group-")), news: { type: string }[] = [], turns: { bot: string; thread: string; prompt: string }[] = [];
  const bots = ["a", "b", "c"].map((id) => ({ id, name: id.toUpperCase(), tasks: [] as TaskRecord[] }));
  const at = { team: ["a", "b"], now: { a: "free", b: "free", c: "free" } as Record<string, "free" | "busy" | "off">, channel: "" };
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
  const open = () => {
    const channels = openEventChannels(dir), threads = createEventChannelThreads({ channels, store: store as never, lines: testLines() });
    let live = true;
    const routines: RoutineManager = new RoutineManager({
      file: join(dir, "routines.json"), botState: (id) => (at.now[id] === "free" ? "ready" : "busy"), createTask: () => null, joinConversation: (run) => wake.threadOf(run),
      batchPrompt: (run) => wake.prompt(run), onRunChanged: (run) => { if (live) wake.runChanged(run); }, startTurn: async (bot, thread, prompt) => { turns.push({ bot, thread, prompt }); },
    });
    const wake = createEventChannelWake({ ownerLacks: () => [],
      channels, threads, check: () => undefined, tell: (one) => { news.push(one); }, conversation: () => ({ messages: [], said: () => true }),
      runs: { enqueueWebhook: (input) => routines.enqueueWebhook(input), cancelRun: (id, reason) => routines.cancelRun(id, reason), runById: (id) => routines.runById(id), runForThread: (thread) => routines.runForThread(thread) }, works: () => false, singleLine: () => false,
      members: (one: SlotFilling) => ("bots" in one ? one.bots : at.team), ready: () => [], botNow: (id: string) => at.now[id] ?? "off",
      questions: { store: { activePath: () => [], messagesFor: () => [], patchMessage: () => null, onChange: () => () => {} }, waits: () => false, stopTurn: async () => {} },
    } as EventChannelWakeDeps);
    return { channels, routines, wake, stop() { if (!live) return; live = false; wake.stop(); routines.close(); channels.close(); } };
  };
  const box = open();
  cleanups.push(() => { box.stop(); rmSync(dir, { recursive: true, force: true }); });
  at.channel = box.channels.create({ flow: { ...flow, nodes: flow.nodes.map((node) => (node.type === "wake" ? { ...node, ...options } : node)) }, slots: { "north-team": filling, "south-team": south }, log: true, by: "p_author" }).id;
  box.channels.newSecret(at.channel, "secret");
  box.channels.setState(at.channel, "on");
  box.wake.start();
  const pass = async (ms = 5_000) => { await vi.advanceTimersByTimeAsync(ms); await box.routines.tick(); };
  return {
    at, turns, news, pass,
    send: (...bodies: unknown[]) => { for (const body of bodies) box.wake.applied(box.channels.apply(at.channel, (known) => decide(box.channels.get(at.channel)!.flow, { body, header: () => undefined }, known))); },
    end: (thread: string) => { box.routines.handleRuntimeEvent({ eventId: `e${++tick}`, provider: "fake", threadId: thread, createdAt: "", type: "turn.completed", ok: true }); },
    trail: () => box.channels.trail(at.channel, 1_000),
    runs: () => box.routines.listRuns().length,
    files: () => readdirSync(dir).map((file) => readFileSync(join(dir, file)).toString("latin1")).join(""),
    fill(north: SlotFilling) { const { flow: now, slots, log, revision } = box.channels.get(at.channel)!; box.channels.revise(at.channel, revision, { flow: now, slots: { ...slots, "north-team": north }, log, by: "p_author" }); },
    /** Off for a while, and on again. */
    async pause(meanwhile: () => void) { box.channels.setState(at.channel, "paused"); meanwhile(); box.channels.setState(at.channel, "on"); box.wake.turnedOn(at.channel); await pass(); },
    restart() { box.stop(); Object.assign(box, open()); box.wake.start(); },
  };
}
const who = (one: ReturnType<typeof world>) => one.turns.map(({ bot }) => bot);
const told = (one: ReturnType<typeof world>, type: string) => one.news.filter((news) => news.type === type);

describe.each<[string, SlotFilling]>([["a group", { unit: "sales" }], ["a list of bots", { bots: ["a", "b"] }]])("a destination that is %s", (_name, filling) => {
  it("gives two subjects that come together to two bots", async () => {
    const one = world(filling);
    one.send(note(1), note(2));
    await one.pass();
    expect(who(one).sort()).toEqual(["a", "b"]);
  });

  it("keeps a subject with its bot, in the same conversation, though another has less to do", async () => {
    const one = world(filling);
    one.send(note(1));
    await one.pass();
    const [first] = one.turns;
    one.end(first!.thread);
    one.send(note(1));
    await one.pass();
    expect(one.turns[1]).toMatchObject({ bot: first!.bot, thread: first!.thread });
  });
});

describe("a group with nobody free", () => {
  it("keeps the notice sealed in the channel, with no run, until one is free", async () => {
    const one = world();
    Object.assign(one.at.now, { a: "busy", b: "busy" });
    one.send(note(1));
    await one.pass();
    expect([one.runs(), one.turns.length, one.files().includes(WORD)]).toEqual([0, 0, false]);
    one.at.now.b = "free";
    await one.pass(MINUTE);
    expect(who(one)).toEqual(["b"]);
  });

  it("gives the first free bot to who has waited longest, not to who just came", async () => {
    const one = world();
    Object.assign(one.at.now, { a: "busy", b: "busy" });
    one.send(note(41));
    await one.pass();
    one.at.now.a = "free";
    one.send(note(42));
    await one.pass(4_100);
    expect(one.turns.map(({ prompt }) => /\b4[12]\b/.exec(prompt)?.[0])).toEqual(["41"]);
  });

  it("tells the author once, after ten minutes", async () => {
    const one = world();
    Object.assign(one.at.now, { a: "busy", b: "busy" });
    one.send(note(1), note(2));
    await one.pass(9 * MINUTE);
    expect(told(one, "waiting")).toEqual([]);
    await one.pass(2 * MINUTE);
    await one.pass(20 * MINUTE);
    expect(told(one, "waiting")).toEqual([{ channel: one.at.channel, type: "waiting", count: 2 }]);
  });

  it("tells of a subject that began to wait later only once it waited as long", async () => {
    const one = world();
    Object.assign(one.at.now, { a: "busy", b: "busy" });
    one.send(note(1));
    await one.pass(11 * MINUTE);
    one.send(note(2));
    await one.pass(9 * MINUTE);
    expect(told(one, "waiting")).toMatchObject([{ count: 1 }]);
    await one.pass(2 * MINUTE);
    expect(told(one, "waiting")).toMatchObject([{ count: 1 }, { count: 2 }]);
  });

  it("counts as busy a bot whose subject has not ended its turn, and goes on as soon as it does", async () => {
    const one = world();
    one.send(note(1), note(2));
    await one.pass();
    one.send(note(3));
    await one.pass();
    expect(one.runs()).toBe(2);
    one.end("a-1");
    await one.pass(2_000);
    expect(who(one)[2]).toBe("a");
  });

  it("wakes nobody for a new subject past a hundred waiting, and says so in the log and to the author", async () => {
    const one = world();
    Object.assign(one.at.now, { a: "busy", b: "busy" });
    for (let id = 1; id <= MAX_WAITING; id++) one.send(note(id));
    await one.pass();
    one.send(note(101), note(1));
    await one.pass();
    expect(one.trail().filter(({ why }) => why === "group-full")).toHaveLength(1);
    expect(told(one, "crowded")).toEqual([{ channel: one.at.channel, type: "crowded", count: 1 }]);
  });

  it("follows what the flow says of both", async () => {
    const one = world(undefined, { tellAfterMinutes: 1, maxWaiting: 1 });
    Object.assign(one.at.now, { a: "busy", b: "busy" });
    one.send(note(1), note(2), note(3));
    await one.pass(2 * MINUTE);
    expect([told(one, "waiting"), told(one, "crowded")]).toMatchObject([[{ count: 1 }], [{ count: 2 }]]);
  });

  it("drops a notice that waits when its subject is closed", async () => {
    const one = world();
    Object.assign(one.at.now, { a: "busy", b: "busy" });
    one.send(note(1));
    await one.pass();
    one.send({ event: "OrderChanged", eventId: "closing", sentAt: "2026-12-22T12:00:00Z", order: { id: 1, status: "closed", assigneeId: null, region: "north", updatedAt: "2026-12-22T12:01:00Z" } });
    one.at.now.a = "free";
    await one.pass(MINUTE);
    expect(who(one)).toEqual([]);
  });

  it("does not spend the limit of notices while it waits", async () => {
    const one = world();
    Object.assign(one.at.now, { a: "busy", b: "busy" });
    one.send(note(1));
    await one.pass();
    expect(one.trail().filter(({ effect }) => effect === "sent")).toEqual([]);
  });

  it("still has it after a stop of the server, and sends it once", async () => {
    const one = world();
    Object.assign(one.at.now, { a: "busy", b: "busy" });
    one.send(note(1));
    await one.pass();
    one.restart();
    one.at.now.a = "free";
    await one.pass(MINUTE);
    await one.pass(MINUTE);
    expect(who(one)).toEqual(["a"]);
  });
});

describe("a team that changes", () => {
  it("gives a new subject to a bot that joined, and tells the author of it once", async () => {
    const one = world();
    one.send(note(1), note(2));
    await one.pass();
    one.at.team = ["a", "b", "c"];
    one.send(note(3));
    await one.pass();
    expect(who(one)[2]).toBe("c");
    one.restart();
    one.send(note(4));
    await one.pass();
    expect(told(one, "joined")).toEqual([{ channel: one.at.channel, type: "joined", slot: "north-team", bots: ["c"] }]);
  });

  it("lets a bot that left finish its subject, and gives it no new one", async () => {
    const one = world();
    one.at.team = ["a"];
    one.send(note(1));
    await one.pass();
    one.end("a-1");
    one.at.team = ["b"];
    one.send(note(1), note(2));
    await one.pass();
    expect(one.turns.slice(1).map(({ bot, thread }) => [bot, thread === "a-1"]).sort()).toEqual([["a", true], ["b", false]]);
  });

  it("gives the subject of a bot that can no longer answer to another, in a new conversation", async () => {
    const one = world();
    one.at.now.b = "off";
    one.send(note(1));
    await one.pass();
    one.end("a-1");
    Object.assign(one.at.now, { a: "off", b: "free" });
    one.send(note(1));
    await one.pass();
    expect(one.turns.map(({ bot, thread }) => [bot, thread])).toEqual([["a", "a-1"], ["b", "b-2"]]);
  });

  it("does not take a bot that is busy as one that left: its subject waits for it", async () => {
    const one = world();
    one.at.now.b = "off";
    one.send(note(1));
    await one.pass();
    one.end("a-1");
    Object.assign(one.at.now, { a: "busy", b: "free" });
    one.send(note(1));
    await one.pass();
    expect(who(one)).toEqual(["a"]);
  });

  it("keeps the bot of a subject that moves to a slot of the same group, and changes it for another group's", async () => {
    for (const [south, stays] of [[{ bots: ["b", "a"] }, true], [{ bots: ["b", "c"] }, false]] as const) {
      const one = world({ bots: ["a", "b"] }, {}, south);
      one.at.now.b = "busy";
      one.send(note(1));
      await one.pass();
      one.end("a-1");
      one.at.now.b = "free";
      one.send(note(1, { region: "south" }));
      await one.pass();
      expect(one.turns[1]!.bot === "a", String(stays)).toBe(stays);
    }
  });

  it("keeps the open subjects of a bot alone with it when others join it in the slot", async () => {
    const one = world({ bots: ["a"] });
    one.send(note(1));
    await one.pass();
    one.end("a-1");
    one.fill({ bots: ["b", "a"] });
    one.send(note(1));
    await one.pass();
    expect(one.turns.map(({ thread }) => thread)).toEqual(["a-1", "a-1"]);
  });

  it("wakes, after a pause, the bot that has the subject", async () => {
    const one = world();
    one.at.now.b = "off";
    one.send(note(1));
    await one.pass();
    one.end("a-1");
    one.at.now.b = "free";
    await one.pause(() => { one.send(note(1)); });
    expect(one.turns.map(({ thread }) => thread)).toEqual(["a-1", "a-1"]);
    expect(told(one, "missed")).toMatchObject([{ woken: 1, left: 0 }]);
  });
});
