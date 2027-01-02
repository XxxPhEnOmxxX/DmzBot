import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { FlowDocument } from "../../shared/event-channel.ts";
import { decide } from "../event-channels/engine.ts";
import { type EventChannels, openEventChannels } from "../event-channels/store.ts";
import type { TaskRecord } from "../store.ts";
import { WORK_LINES_DB_FILE } from "../work-lines/db.ts";
import { createEventChannelThreads } from "./event-channel-thread.ts";
import { createWorkLinesHost } from "./work-lines-host.ts";

const HOUR = 3_600_000;
const flowOf = (name: string): FlowDocument => JSON.parse(readFileSync(new URL(`../testing/fixtures/event-flows/format-1/${name}.json`, import.meta.url), "utf8")) as FlowDocument;
const cleanups: Array<() => void> = [];
afterEach(() => { vi.restoreAllMocks(); for (const clean of cleanups.splice(0).reverse()) clean(); });

let tick = 0;
const order = (more: object = {}) => ({ event: "OrderChanged", eventId: `t${++tick}`, sentAt: "2026-12-22T12:00:00Z", order: { id: 7, status: "new", assigneeId: null, region: "north", updatedAt: "2026-12-22T12:00:00Z", ...more } });

function world(edit?: (flow: FlowDocument) => void, damaged = false, kept?: (threadId: string) => boolean, guides?: (channel: string, bot: string) => boolean, subjectClosed?: (thread: string, event: string) => void, zone?: (person: string) => string | undefined) {
  const dir = mkdtempSync(join(tmpdir(), "dmz-channel-thread-")), clock = { now: Date.UTC(2026, 11, 22, 12) };
  const flow = flowOf("work-orders");
  edit?.(flow);
  const channels: EventChannels = openEventChannels(dir, { now: () => clock.now });
  if (damaged) writeFileSync(join(dir, WORK_LINES_DB_FILE), "damaged");
  const lines = createWorkLinesHost({ dataDir: dir });
  cleanups.push(() => { lines.close(); channels.close(); rmSync(dir, { recursive: true, force: true }); });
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
  const threads = createEventChannelThreads({ channels, store: store as never, lines, ...(kept ? { kept } : {}), ...(guides ? { guides } : {}), ...(subjectClosed ? { subjectClosed } : {}), ...(zone ? { zone } : {}), now: () => clock.now });
  const send = (body: unknown) => channels.apply(channel, (known) => decide(channels.get(channel)!.flow, { body, header: () => undefined }, known));
  /** One notice, up to its batch. */
  const wake = (more: object = {}) => {
    send(order(more));
    clock.now += 5_000;
    const [batch] = channels.due().ready;
    return batch!;
  };
  const done = (batch: { id: string }) => { channels.queued(batch.id, batch.id); channels.start(batch.id); channels.finished(batch.id); };
  return { channels, channel, clock, bots, store, threads, lines, send, wake, done };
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

  it("ends once nothing is owed in it, but not over a question still open, and the next notice gets a new one", () => {
    const one = world(), batch = one.wake(), thread = one.threads.open(batch, "a"), told: string[] = [];
    one.threads.whenEnded((ended) => told.push(ended));
    const questions = vi.spyOn(one.channels.questions, "of").mockReturnValueOnce([{}] as never);
    one.threads.workDone(thread, "done");
    expect(one.channels.conversations.about(thread)).not.toBeNull();
    questions.mockRestore();
    one.threads.workDone(thread, "cancelled"); one.threads.workDone(thread, "done");
    expect(told).toEqual([thread]);
    expect(one.bots[0]!.tasks[0]!.closedBy).toMatchObject({ botId: "a" });
    const registry = one.lines.registry()!, line = registry.lineOfThread(thread)!;
    expect(registry.sessionsOf(line.id)).toMatchObject([{ thread, outcome: "cancelled" }]);
    one.done(batch);
    const next = one.threads.open(one.wake({ updatedAt: "2026-12-22T13:00:00Z" }), "a");
    expect(next).not.toBe(thread);
    expect(registry.lineOfThread(next)?.id).toBe(line.id);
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

  it("is titled with the hour where the author of the channel is", () => {
    const { threads, wake, bots, clock } = world(undefined, false, undefined, undefined, undefined, (person) => (person === "p_author" ? "Asia/Tokyo" : undefined));
    threads.open(wake(), "a");
    expect(bots[0]!.tasks[0]!.title).toContain(new Date(clock.now + 9 * HOUR).toISOString().slice(0, 16).replace("T", " "));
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

describe("the line of work a conversation is a session of", () => {
  const subject = (options: object) => (flow: FlowDocument) => { Object.assign(flow.nodes.find(({ id }) => id === "order")!, options); };
  const closing = (one: ReturnType<typeof world>, thread: string, batch: { id: string }) => { one.done(batch); one.send(order({ status: "closed" })); one.threads.settle(); expect(one.store.taskByThread("a", thread)!.closedBy).toBeDefined(); };
  const lineOf = (one: ReturnType<typeof world>, thread: string) => one.lines.registry()!.lineOfThread(thread);
  const sessions = (one: ReturnType<typeof world>, thread: string) => one.lines.registry()!.sessionsOf(lineOf(one, thread)!.id);

  it("goes on when the subject ends and comes back: two sessions, one line", () => {
    const one = world(), batch = one.wake(), first = one.threads.open(batch, "a");
    closing(one, first, batch);
    const second = one.threads.open(one.wake(), "a");
    expect(second).not.toBe(first);
    expect(lineOf(one, second)).toEqual(lineOf(one, first));
    expect(sessions(one, second)).toMatchObject([{ thread: first, outcome: "done" }, { thread: second, outcome: null, endedAt: null }]);
    expect(lineOf(one, first)).toMatchObject({ bot: "a", origin: "item", source: one.channel, ref: batch.subject, label: null });
  });

  it("is each session's own when the flow keeps nothing", () => {
    const one = world(subject({ memory: "disposable" })), batch = one.wake(), first = one.threads.open(batch, "a");
    closing(one, first, batch);
    const second = one.threads.open(one.wake(), "a");
    expect(lineOf(one, second)!.id).not.toBe(lineOf(one, first)!.id);
    expect([lineOf(one, first)!.ref, one.threads.intro(second)]).toEqual([null, ""]);
  });

  it("is one for each event in a channel without a subject", () => {
    const one = world(), notice = (id: string) => ({ id, channel: one.channel, subject: null });
    const [first, second] = [one.threads.open(notice("x"), "a"), one.threads.open(notice("y"), "a")];
    expect(lineOf(one, first)!.id).not.toBe(lineOf(one, second)!.id);
    expect(lineOf(one, first)).toMatchObject({ origin: "item", ref: null });
  });

  it("is still the subject's when each event has a conversation of its own", () => {
    const one = world(subject({ conversation: "per-event" })), batch = one.wake(), first = one.threads.open(batch, "a");
    one.done(batch);
    one.threads.turnEnded(first, "failed");
    const second = one.threads.open(one.wake(), "a");
    expect(sessions(one, second)).toMatchObject([{ thread: first, outcome: "failed" }, { thread: second, outcome: null }]);
  });

  it("is of what the configuration says it is about, under the name it gives", () => {
    const one = world(subject({ about: "contact", label: "Pedido" }));
    expect(lineOf(one, one.threads.open(one.wake(), "a"))).toMatchObject({ origin: "contact", label: "Pedido" });
  });

  it("gets no second session from the same notice asked again, also after a stop halfway", () => {
    const one = world(), batch = one.wake(), thread = one.threads.open(batch, "a");
    one.threads.open(batch, "a");
    one.channels.conversations.forget(thread);
    one.threads.open(batch, "a");
    expect(sessions(one, thread)).toHaveLength(1);
    // Stopped right after the conversation was made, before its line was written.
    one.channels.conversations.forget(thread);
    one.lines.registry()!.forgetThread(thread);
    expect(one.threads.open(batch, "a")).toBe(thread);
    expect(sessions(one, thread)).toHaveLength(1);
  });

  it("hands over to the other bot's line, which opens with how the first one ended", () => {
    const one = world(), batch = one.wake(), first = one.threads.open(batch, "a");
    one.done(batch);
    const second = one.threads.open(one.wake(), "b"), to = lineOf(one, second)!;
    expect(to).toMatchObject({ bot: "b", ref: batch.subject });
    expect(to.id).not.toBe(lineOf(one, first)!.id);
    expect(sessions(one, first)).toMatchObject([{ outcome: "handed-over", to: to.id }]);
    expect(sessions(one, second)).toMatchObject([{ from: first }]);
    expect(one.threads.intro(second)).toContain("handed over");
    expect(one.threads.intro(first)).toBe("");
  });

  it("closes a conversation whose subject the flow ended, with what it owed, before the notice that opened it goes to another", () => {
    const told: string[][] = [], one = world(undefined, false, undefined, undefined, (thread, event) => { told.push([thread, event]); });
    const batch = one.wake(), first = one.threads.open(batch, "a");
    expect(one.threads.over(first)).toBe(false);
    one.send(order({ status: "closed" }));
    expect(told).toEqual([]);
    expect(one.threads.over(first)).toBe(true);
    expect(told.map(([thread]) => thread)).toEqual([first]);
    expect(one.threads.open(batch, "a")).not.toBe(first);
  });

  it("tells of the event that ended its subject, once, and of no other end", () => {
    const told: string[][] = [], one = world(undefined, false, undefined, undefined, (thread, event) => { told.push([thread, event]); });
    const first = one.wake(), thread = one.threads.open(first, "a");
    one.done(first);
    one.send(order({ status: "closed" }));
    one.threads.settle(); one.threads.settle();
    expect(told).toEqual([[thread, "OrderChanged"]]);
    const next = one.wake(), other = one.threads.open(next, "a");
    one.done(next);
    one.threads.workDone(other, "done");
    expect(told).toHaveLength(1);
  });

  it("opens nothing and closes nothing while the registry cannot be read", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const one = world(undefined, true), batch = one.wake();
    expect(() => one.threads.open(batch, "a")).toThrow(/work-lines/);
    expect(one.bots[0]!.tasks).toEqual([]);
    one.store.createTask("a", "Old", false, undefined, undefined, undefined, undefined, undefined, undefined, "old");
    one.channels.conversations.opened({ thread: "a-1", bot: "a", channel: one.channel, subject: batch.subject });
    one.channels.conversations.end("a-1");
    one.threads.settle();
    expect(one.store.taskByThread("a", "a-1")!.closedBy).toBeUndefined();
    expect(one.channels.conversations.ended()).toHaveLength(1);
  });
});

describe("a conversation someone acts on", () => {
  it("ends when cancelled, and the next notice of its subject opens another in the same line", () => {
    const one = world(), batch = one.wake(), thread = one.threads.open(batch, "a"), told: string[] = [], subject = { channel: one.channel, subject: batch.subject };
    one.threads.whenEnded((ended) => told.push(ended));
    expect(one.threads.whereTo(subject, "a")).toEqual({ thread });
    one.threads.cancel(thread);
    one.threads.cancel(thread);
    expect([told, one.store.taskByThread("a", thread)?.closedBy]).toEqual([[thread], expect.anything()]);
    const registry = one.lines.registry()!, line = registry.lineOfThread(thread)!, where = one.threads.whereTo(subject, "a") as { key: never };
    expect(registry.sessionsOf(line.id)).toMatchObject([{ outcome: "cancelled" }]);
    expect(registry.lineAt(where.key), "found with nothing opened").toEqual(line);
    one.done(batch);
    const next = one.threads.open(one.wake({ status: "doing", updatedAt: "2026-12-22T13:00:00Z" }), "a");
    expect([next === thread, registry.lineOfThread(next)?.id]).toEqual([false, line.id]);
  });

  it("stays open while someone has it, whatever its work comes to", () => {
    let kept = true;
    const one = world(undefined, false, () => kept), thread = one.threads.open(one.wake(), "a");
    one.threads.workDone(thread, "cancelled");
    expect(one.store.taskByThread("a", thread)?.closedBy).toBeUndefined();
    kept = false;
    one.threads.workDone(thread, "done");
    expect(one.store.taskByThread("a", thread)?.closedBy).toBeDefined();
  });
});

describe("a session beside one that works", () => {
  const working = (edit?: (flow: FlowDocument) => void, guides?: (channel: string, bot: string) => boolean) => {
    const one = world(edit, false, undefined, guides), batch = one.wake(), main = one.threads.open(batch, "a");
    // Its turn began, and does not end.
    one.channels.queued(batch.id, batch.id);
    one.channels.start(batch.id);
    return { ...one, main, line: () => one.lines.registry()!.lineOfThread(main)!.id };
  };
  const open = ({ lines, line }: Pick<ReturnType<typeof working>, "lines" | "line">) => lines.registry()!.sessionsOf(line()).filter(({ endedAt }) => endedAt === null).map(({ thread }) => thread);

  it("is of the same line, for what arrives meanwhile, and the subject stays with the first", () => {
    const one = working(), next = one.wake({ status: "doing" }), beside = one.threads.beside(next, "a")!;
    expect(beside).not.toBe(one.main);
    expect(open(one)).toEqual([one.main, beside]);
    expect(one.channels.conversations.current(one.channel, next.subject!)).toEqual({ thread: one.main, bot: "a" });
    expect([one.threads.answers(beside), one.threads.answers(one.main), one.threads.answers("other")]).toEqual([true, false, false]);
  });

  it("is one at most, which the other notices join, and the same notice gets the same answer", () => {
    const one = working(), second = one.wake({ status: "doing" }), beside = one.threads.beside(second, "a");
    one.done(second);
    expect(one.threads.beside(one.wake({ status: "new" }), "a")).toBe(beside);
    expect([one.threads.beside(second, "a"), one.threads.open(second, "a")]).toEqual([beside, beside]);
    expect(open(one)).toHaveLength(2);
  });

  it("ends with its turn, alone, and the next one is another", () => {
    const one = working(), second = one.wake({ status: "doing" }), beside = one.threads.beside(second, "a")!;
    one.done(second);
    one.threads.turnEnded(one.main);
    one.threads.turnEnded(beside);
    expect(open(one)).toEqual([one.main]);
    expect(one.store.taskByThread("a", beside)!.closedBy).toBeTruthy();
    expect(one.threads.answers(beside)).toBe(false);
    const third = one.wake({ status: "new" });
    expect(one.threads.beside(third, "a")).not.toBe(beside);
  });

  it("shares a line that starts empty each time too", () => {
    const one = working((flow) => { Object.assign(flow.nodes.find(({ type }) => type === "subject")!, { memory: "disposable" }); });
    const beside = one.threads.beside(one.wake({ status: "doing" }), "a")!;
    expect(one.lines.registry()!.lineOfThread(beside)!.id).toBe(one.line());
  });

  it("is told how the one that works stands, and that one is not", () => {
    const one = working();
    one.lines.registry()!.stateFacts(one.main, { status: "working", blocked: null });
    one.lines.registry()!.stateWords(one.main, { goal: "Sort the batch", done: [], pending: [] });
    const beside = one.threads.beside(one.wake({ status: "doing" }), "a")!;
    expect(one.threads.intro(beside)).toContain("Goal: Sort the batch");
    expect(one.threads.intro(one.main)).toBe("");
  });

  it("is told how to guide the other only where this channel lets that bot act alone", () => {
    const asked: string[][] = [], one = working(undefined, (...of) => { asked.push(of); return true; });
    const beside = one.threads.beside(one.wake({ status: "doing" }), "a")!;
    expect(one.threads.intro(beside)).toContain(`line_act with action guide and line ${one.line().slice(0, 8)}`);
    expect(asked).toEqual([[one.channel, "a"]]);
    const two = working();
    expect(two.threads.intro(two.threads.beside(two.wake({ status: "doing" }), "a")!)).not.toContain("line_act");
  });

  it("is of nothing else: no open conversation, another bot, or notices that each have their own", () => {
    const one = world();
    expect(one.threads.beside(one.wake(), "a")).toBeNull();
    const two = working();
    expect(two.threads.beside(two.wake({ status: "doing" }), "b")).toBeNull();
    const each = working((flow) => { Object.assign(flow.nodes.find(({ type }) => type === "subject")!, { conversation: "per-event" }); });
    const other = each.wake({ status: "doing" });
    expect(each.threads.beside(other, "a")).toBeNull();
    expect([each.threads.answers(each.main), each.threads.answers(each.threads.open(other, "a"))]).toEqual([false, false]);
  });

  it("is what the channel's step asks for, unless it says to wait", () => {
    const one = working(), waits = working((flow) => { Object.assign(flow.nodes.find(({ type }) => type === "subject")!, { onBusy: "wait" }); });
    const of = ({ channels, channel, main }: ReturnType<typeof working>) => channels.onBusy(channel, channels.conversations.about(main)!.subject);
    expect([of(one), of(waits), one.channels.onBusy(one.channel, null)]).toEqual(["answer", "wait", "answer"]);
  });
});
