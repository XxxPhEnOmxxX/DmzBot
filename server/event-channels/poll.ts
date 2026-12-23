import { readPoll } from "./poll-diff.ts";
import { type PollCall, PollFailed, type PollFailure, type PollRunner } from "./poll-run.ts";
import type { Applied, EventChannels } from "./store.ts";

export const POLLS_AT_ONCE = 4;

export interface Poller {
  /** Runs what is due, one round at a time for each channel. Whoever has the clock calls it (due-timer.ts). */
  run(): Promise<void>;
  /** When the next round is due, or null. */
  next(): number | null;
}

export interface PollerOptions {
  /** After each part of a round that made events is stored, as for a request (intake.ts). */
  stored?(channel: string, applied: Applied): void;
  /** `paused`: it failed too many times in a row, and its owner should know. `cancelled`: runs that must not start. */
  failed?(channel: string, outcome: { why: PollFailure; paused: boolean; cancelled: string[] }): void;
}

/** Security: only what kind of error it was, since its message may quote what the system sent. */
const report = (id: string, what: string, error: unknown) =>
  console.error(`event channels: ${id} ${what} (${error instanceof Error ? error.name : "error"}${(error as { code?: unknown } | null)?.code ? ` ${String((error as { code: unknown }).code)}` : ""})`);

export function createPoller(store: EventChannels, runner: PollRunner, { stored, failed }: PollerOptions = {}): Poller {
  let turn = Promise.resolve();
  /** Whatever else the server has to do goes first. Taken in turns, so rounds of several channels do not add up. */
  const others = () => (turn = turn.then(() => new Promise((free) => { setImmediate(free); })));

  async function round(id: string): Promise<void> {
    const channel = store.get(id);
    if (!channel || (channel.state !== "on" && channel.state !== "watching")) return;
    const { call } = channel.flow.nodes.find(({ poll }) => poll !== undefined)!.poll as { call: PollCall };
    try {
      const cursor = store.pollCursor(id);
      const answer = await runner.run(call, { cursor, secret: (name, origin) => store.callSecret(id, name, origin) });
      await others();
      for (const applied of store.polled(id, channel.revision, readPoll(channel.flow, answer, cursor))) {
        try { if (applied.results.length) stored?.(id, applied); } catch (error) { report(id, "stored a poll, and what follows it failed", error); }
        await others();
      }
    } catch (error) {
      const why = error instanceof PollFailed ? error.why : "internal";
      if (why === "internal") report(id, "could not finish a poll", error);
      const outcome = store.pollFailed(id, channel.revision, why);
      failed?.(id, { why, ...outcome });
    }
  }

  async function all(): Promise<void> {
    const due = store.duePolls();
    await Promise.all(Array.from({ length: Math.min(POLLS_AT_ONCE, due.length) }, async () => {
      for (let id = due.shift(); id !== undefined; id = due.shift()) {
        try { await round(id); } catch (error) { report(id, "ended a poll, and what follows it failed", error); }
      }
    }));
  }

  let running: Promise<void> | null = null;
  return {
    run: () => (running ??= all().finally(() => { running = null; })),
    next: () => store.nextPoll(),
  };
}
