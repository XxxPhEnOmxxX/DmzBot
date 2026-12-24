import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import type { FlowDocument } from "../../shared/event-channel.ts";
import { decide } from "../event-channels/engine.ts";
import { type EventChannels, openEventChannels } from "../event-channels/store.ts";
import type { TaskRecord } from "../store.ts";
import { createEventChannelThreads } from "./event-channel-thread.ts";

const HOUR = 3_600_000;
const flowOf = (name: string): FlowDocument => JSON.parse(readFileSync(new URL(`../testing/fixtures/event-flows/format-1/${name}.json`, import.meta.url), "utf8")) as FlowDocument;
const cleanups: Array<() => void> = [];
afterEach(() => { for (const clean of cleanups.splice(0).reverse()) clean(); });

let tick = 0;
const order = (more: object = {}) => ({ event: "OrderChanged", eventId: `t${++tick}`, sentAt: "2026-12-22T12:00:00Z", order: { id: 7, status: "new", assigneeId: null, region: "north", updatedAt: "2026-12-22T12:00:00Z", ...more } });

function world(edit?: (flow: FlowDocument) => void) {
  const dir = mkdtempSync(join(tmpdir(), "dmz-channel-thread-")), clock = { now: Date.UTC(2026, 11, 22, 12) };
  const flow = flowOf("work-orders");
  edit?.(flow);
  const channels: EventChannels = openEventChannels(dir, { now: () => clock.now });
  cleanups.push(() => { channels.close(); rmSync(dir, { recursive: true, force: true }); });
  const channel = channels.create({ flow, slots: { "north-team": { bots: ["a"] } }, log: true, by: "p_author" }).id;
  channels.newSecret(channel, "secret");
  channels.setState(channel, "on");
  const bots = [{ id: "a", name: "Ada" }, { id: "b", name: "Bo" }].map((bot) => ({ ...bot, tasks: [] as TaskRecord[] }));
  const store = {
    bot: (id: string) => bots.find((bot) => bot.id === id) ?? null,
    tasks: (id: string) => store.bot(id)?.tasks ?? [],
    taskByThread: (id: string, threadId: string) => store.tasks(id).find((task) => task.threadId === threadId),
    createTask(id: string, title: string, activate: boolean, _project: undefined, openedBy: unknown, _level: undefined, _model: undefined, _cwd: undefined, _shown: undefined, creationKey: string) {
      expect(activate, "never takes the person's open conversation").toBe(false);
      const task = { threadId: `${id}-${bots.flatMap((bot) => bot.tasks).length + 1}`, title, openedBy, creationKey } as unknown as TaskRecord;
      store.bot(id)?.tasks.push(task);
      return task;
    },
    setTaskClosedBy(id: string, threadId: string, closedBy: TaskRecord["closedBy"] | null) {
      const task = store.taskByThread(id, threadId);
      if (task && closedBy) task.closedBy = closedBy;
      return task ?? null;
    },
  };
  const threads = createEventChannelThreads({ channels, store: store as never, now: () => clock.now });
  const send = (body: unknown) => channels.apply(channel, (known) => decide(channels.get(channel)!.flow, { body, header: () => undefined }, known));
  /** One notice, up to its batch. */
  const wake = (more: object = {}) => {
    send(order(more));
    clock.now += 5_000;
    const [batch] = channels.due().ready;
    return batch!;
  };
  const done = (batch: { id: string }) => { channels.queued(batch.id, batch.id); channels.start(batch.id); channels.finished(batch.id); };
  return { channels, channel, clock, bots, store, threads, send, wake, done };
}

describe("the conversation of a subject", () => {
  it("says what it is about while it is open", () => {
    const one = world(), batch = one.wake(), thread = one.threads.open(batch, "a");
    const about = { channel: one.channel, subject: batch.subject };
    expect(one.channels.conversations.about(thread)).toEqual(about);
    expect(one.channels.conversations.live()).toEqual([{ thread, bot: "a", ...about }]);
    one.channels.conversations.end(thread);
    expect([one.channels.conversations.about(thread), one.channels.conversations.about("other"), one.channels.conversations.live()]).toEqual([null, null, []]);
  });

  it("is one for each subject, and the next notice goes to the same", () => {
    const { threads, wake, done, bots } = world();
    const first = wake(), thread = threads.open(first, "a");
    done(first);
    expect(threads.open(wake({ id: 8 }), "a")).not.toBe(thread);
    expect(threads.open(wake(), "a")).toBe(thread);
    expect(bots[0]!.tasks[0]).toMatchObject({ openedBy: { kind: "channel", botId: "a", name: "Ada" } });
  });

  it("numbers the titles that would be the same: subjects that open in one minute with one bot", () => {
    const { threads, wake, bots, clock } = world((flow) => { flow.name = "n".repeat(80); });
    for (const id of [1, 2, 3]) threads.open(wake({ id }), "a");
    const [first, second, third] = bots[0]!.tasks.map((task) => task.title);
    expect(first).toMatch(/ \d{2}:\d{2}$/);
    expect([second, third]).toEqual([`${first} · 2`, `${first} · 3`]);
    expect(third!.length, "a longer title is cut").toBeLessThanOrEqual(80);
    // One deleted in between leaves no two alike.
    bots[0]!.tasks.splice(1, 1);
    threads.open(wake({ id: 4 }), "a");
    expect(new Set(bots[0]!.tasks.map((task) => task.title)).size).toBe(3);
    clock.now += 60_000;
    threads.open(wake({ id: 5 }), "a");
    expect(bots[0]!.tasks.at(-1)!.title).toMatch(/ \d{2}:\d{2}$/);
  });

  it("is titled by the channel and the hour, never by the subject", () => {
    const { threads, wake, bots, channels, channel } = world();
    threads.open(wake({ id: 987654 }), "a");
    const { title } = bots[0]!.tasks[0]!;
    expect(title).toContain(channels.get(channel)!.flow.name);
    expect(title).toMatch(/\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/);
    expect(title).not.toContain("987654");
  });

  it("is the same one when its opening is tried again after a crash", () => {
    const { threads, wake, channels, bots } = world(), batch = wake();
    const thread = threads.open(batch, "a");
    channels.conversations.forget(thread);
    expect(threads.open(batch, "a")).toBe(thread);
    expect(bots[0]!.tasks).toHaveLength(1);
  });

  it("closes when its subject does, and the next notice opens another", () => {
    const { threads, wake, done, send, store } = world();
    const batch = wake(), thread = threads.open(batch, "a");
    done(batch);
    send(order({ status: "closed" }));
    threads.settle();
    expect(store.taskByThread("a", thread)!.closedBy).toMatchObject({ botId: "a" });
    expect(threads.open(wake(), "a")).not.toBe(thread);
  });

  it("closes after its idle time, also when the next event comes before anyone sweeps", () => {
    for (const sweeps of [true, false]) {
      const { threads, wake, done, clock, channels, store } = world();
      const batch = wake(), thread = threads.open(batch, "a");
      done(batch);
      clock.now += 168 * HOUR;
      if (sweeps) channels.sweep();
      expect(threads.open(wake(), "a"), String(sweeps)).not.toBe(thread);
      threads.settle();
      expect(store.taskByThread("a", thread)!.closedBy, String(sweeps)).toBeDefined();
    }
  });

  it("stays open while its subject is only silenced", () => {
    const { threads, wake, done, send, store } = world();
    const batch = wake(), thread = threads.open(batch, "a");
    done(batch);
    send(order({ assigneeId: "9" }));
    threads.settle();
    expect(store.taskByThread("a", thread)!.closedBy).toBeUndefined();
  });

  it("closes when the subject goes to another bot, which opens its own", () => {
    const { threads, wake, done, store } = world();
    const batch = wake(), thread = threads.open(batch, "a");
    done(batch);
    const other = threads.open(wake(), "b");
    expect(store.taskByThread("b", other)).toBeDefined();
    expect(store.taskByThread("a", thread)!.closedBy).toBeDefined();
  });

  it("is opened anew when someone deleted or closed it", () => {
    const { threads, wake, done, bots, store } = world();
    const one = wake(), first = threads.open(one, "a");
    done(one);
    bots[0]!.tasks = [];
    const two = wake(), second = threads.open(two, "a");
    done(two);
    expect(store.taskByThread("a", second)).toBeDefined();
    store.setTaskClosedBy("a", second, { botId: "a", name: "Ada", at: 1 });
    expect([first, second]).not.toContain(threads.open(wake(), "a"));
  });

  it("is one for each notice when the flow says so, and ends with its turn", () => {
    const { threads, wake, done, store } = world((flow) => { flow.nodes.find(({ id }) => id === "order")!.conversation = "per-event"; });
    const one = wake(), first = threads.open(one, "a");
    expect(threads.open(one, "a"), "the same notice tried again").toBe(first);
    done(one);
    threads.turnEnded(first);
    expect(store.taskByThread("a", first)!.closedBy).toBeDefined();
    expect(threads.open(wake(), "a")).not.toBe(first);
  });

  it("does not end with a turn when it is its subject's", () => {
    const { threads, wake, store } = world(), thread = threads.open(wake(), "a");
    threads.turnEnded(thread);
    expect(store.taskByThread("a", thread)!.closedBy).toBeUndefined();
  });

  it("is refused for a bot that is gone", () => {
    const { threads, wake } = world();
    expect(() => threads.open(wake(), "nobody")).toThrow();
  });
});

describe("whose the asks of a subject's conversation are", () => {
  it("are its channel's author's, also once the channel is deleted, which closes it", () => {
    const { threads, wake, channels, channel, store } = world(), thread = threads.open(wake(), "a");
    expect([threads.authorOf(thread), threads.authorOf("another")]).toEqual(["p_author", null]);
    channels.delete(channel, "channel");
    expect(threads.authorOf(thread)).toBe("p_author");
    threads.settle();
    expect(store.taskByThread("a", thread)!.closedBy).toBeDefined();
  });

  it("are nobody's once the conversation is deleted", () => {
    const { threads, wake } = world(), thread = threads.open(wake(), "a");
    threads.deleted(thread);
    expect(threads.authorOf(thread)).toBeNull();
  });
});
