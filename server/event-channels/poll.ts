import { type PollContent, pollCallOf } from "./poll-call.ts";
import { pollReading } from "./poll-diff.ts";
import { PollFailed, type PollFailure } from "./poll-failed.ts";
import type { PollCall, PollRunner } from "./poll-run.ts";
import { channelLists } from "./registry/index.ts";
import { findEntry } from "./registry/schema.ts";
import { type CursorAs, sentCursor } from "./poll-since.ts";
import type { Applied, EventChannels } from "./store.ts";

export const POLLS_AT_ONCE = 4;
/** No kind of call is named like this. */
const APART = "(apart)";

export interface Poller {
  /** Runs what is due, one round at a time for each channel. */
  run(): Promise<void>;
  /** The same, a line at a time: one for each kind of call that has its own, so a slow one keeps no other waiting. Each
   * takes a clock of its own (due-timer.ts), and does nothing when what is due is for another. */
  readonly lines: readonly (() => Promise<void>)[];
  /** Does `work`, which asks what this flow says, in its call's own line: null, and not done, while a round or another work
   * has it. A round due meanwhile waits. */
  beside<T>(content: PollContent, work: () => Promise<T>): Promise<T> | null;
  /** When the next round is due, or null. */
  next(): number | null;
}

export interface PollerOptions {
  now?(): number;
  /** Its turn came so late that `rounds` of its own interval went by while it waited: none of them is made up for. */
  skipped?(channel: string, rounds: number): void;
  /** Whether the channel may ask now, read right before each round. One that may not is a failed round: nothing is asked. */
  allowed?(channel: string): boolean;
  /** Whether this call starts a program on this server, whatever its kind: those run one at a time, in a line of their own. */
  apart?(content: PollContent): boolean;
  /** After each part of a round that made events is stored, as for a request (intake.ts). */
  stored?(channel: string, applied: Applied): void;
  /** `tell`: its owner should know now, since it keeps failing or was just paused for it. `cancelled`: runs that must not start. */
  failed?(channel: string, outcome: { why: PollFailure; paused: boolean; tell: boolean; cancelled: string[] }): void;
}

/** Security: only what kind of error it was, since its message may quote what the system sent. */
const report = (id: string, what: string, error: unknown) =>
  console.error(`event channels: ${id} ${what} (${error instanceof Error ? error.name : "error"}${(error as { code?: unknown } | null)?.code ? ` ${String((error as { code: unknown }).code)}` : ""})`);

export function createPoller(store: EventChannels, runner: PollRunner, { now = Date.now, allowed, apart, stored, failed, skipped }: PollerOptions = {}): Poller {
  let turn = Promise.resolve();
  /** Whatever else the server has to do goes first. Taken in turns, so rounds of several channels do not add up. */
  const others = () => (turn = turn.then(() => new Promise((free) => { setImmediate(free); })));

  /** Since when each channel was seen waiting for its turn. Seen, not worked out from its last round, so that a pause or a
   * server that was off counts for nothing. */
  const waiting = new Map<string, number>(), asking = new Set<string>();
  function dueNow(): string[] {
    const due = store.duePolls().filter((id) => !asking.has(id)), still = new Set(due);
    for (const id of waiting.keys()) if (!still.has(id)) waiting.delete(id);
    for (const id of due) if (!waiting.has(id)) waiting.set(id, now());
    return due;
  }
  function late(id: string, everyMinutes: number): void {
    const since = waiting.get(id), rounds = since === undefined ? 0 : Math.floor((now() - since) / (everyMinutes * 60_000));
    waiting.delete(id);
    try { if (rounds > 0) skipped?.(id, rounds); } catch (error) { report(id, "skipped polls, and what follows it failed", error); }
  }

  async function round(id: string): Promise<void> {
    const channel = store.get(id);
    if (!channel || (channel.state !== "on" && channel.state !== "watching")) return;
    const { call, items, everyMinutes, cursorAs = "value" } = channel.flow.nodes.find(({ poll }) => poll !== undefined)!.poll as { call: PollCall; items: string; everyMinutes: number; cursorAs?: CursorAs };
    late(id, everyMinutes);
    try {
      if (allowed && !allowed(id)) throw new PollFailed("not-allowed");
      const cursor = store.pollCursor(id);
      const { pages, state } = await runner.run(call, { channel: id, content: channel, items, state: store.pollState(id), cursor: sentCursor(cursor, cursorAs), secret: (name, origin) => store.callSecret(id, name, origin) });
      const reading = pollReading(channel.flow, cursor);
      for (const page of pages) { await others(); reading.add(page); }
      await others();
      for (const applied of store.polled(id, channel.revision, { ...reading.done(), ...(state === undefined ? {} : { state }) })) {
        try { if (applied.results.length) stored?.(id, applied); } catch (error) { report(id, "stored a poll, and what follows it failed", error); }
        await others();
      }
    } catch (error) {
      const why = error instanceof PollFailed ? error.why : "internal";
      if (why === "internal") report(id, "could not finish a poll", error);
      const outcome = store.pollFailed(id, channel.revision, why, error instanceof PollFailed ? error.askedMs : 0);
      failed?.(id, { why, ...outcome });
    }
  }

  const lineOf = (content: PollContent): string | null => {
    if (apart?.(content)) return APART;
    const kind = pollCallOf(content.flow)?.kind;
    return kind !== undefined && findEntry(channelLists, "calls", kind)?.atOnce !== undefined ? kind : null;
  };

  async function all(line: string | null, atOnce: number): Promise<void> {
    const due = dueNow().filter((id) => { const channel = store.get(id); return (channel && lineOf(channel)) === line; });
    await Promise.all(Array.from({ length: Math.min(atOnce, due.length) }, async () => {
      for (let id = due.shift(); id !== undefined; id = due.shift()) {
        asking.add(id);
        try { await round(id); } catch (error) { report(id, "ended a poll, and what follows it failed", error); } finally { asking.delete(id); }
        dueNow();
      }
    }));
  }

  const tracks = [{ name: null, atOnce: POLLS_AT_ONCE }, { name: APART, atOnce: 1 }, ...channelLists.calls.flatMap(({ name, atOnce }) => (atOnce === undefined ? [] : [{ name, atOnce }]))].map(({ name, atOnce }) => {
    let running: Promise<void> | null = null;
    const hold = (work: Promise<void>) => (running = work.finally(() => { running = null; }));
    return { name, run: () => running ?? hold(all(name, atOnce)), hold, held: () => running !== null };
  }), lines = tracks.map(({ run }) => run);
  return {
    lines,
    run: async () => { await Promise.all(lines.map((line) => line())); },
    beside(content, work) {
      const name = lineOf(content), track = tracks.find((one) => one.name === name)!;
      if (name === null) return work();
      if (track.held()) return null;
      const done = work();
      void track.hold(done.then(() => {}, () => {}));
      return done;
    },
    next: () => store.nextPoll(),
  };
}
