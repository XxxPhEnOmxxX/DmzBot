// Ends the sessions of work nothing happens in any more (ADR 0034): what comes next opens another of the same line, with
// its notes and how the last ones ended. It goes by where the line comes from and by nothing it is about: a person's and a
// room's never end here, and a conversation an entry channel has open ends by that channel's own time, which asks here when
// it was last used. Nothing is kept for this, so a restart changes nothing.
import type { IdleHours } from "../../shared/idle-hours.ts";
import type { Store } from "../store.ts";
import type { Line } from "../work-lines/lines.ts";
import type { WorkLinesHost } from "./work-lines-host.ts";

const HOUR = 60 * 60_000;

export interface LineIdleDeps {
  /** `features.singleLine`. */
  on(): boolean;
  lines: Pick<WorkLinesHost, "registry">;
  store: Pick<Store, "bots" | "bot" | "taskByThread" | "setTaskClosedBy">;
  /** What is owed in a session or in its line. Undefined while it cannot be known. */
  demands(): { openFor(at: { line: string; thread: string }): boolean; lastClosedFor(at: { line: string; thread: string }): number } | undefined;
  /** Paused, or taken over by an operator. */
  held(line: string): boolean;
  /** A turn or a run goes on there, or something waits for its turn. */
  works(botId: string, threadId: string): boolean;
  /** A question there has no answer yet. */
  asks(threadId: string): boolean;
  /** Work it handed to a teammate or a room is not back yet. */
  awaits(threadId: string): boolean;
  /** Something came in or is to go out by the line's messenger, and has not yet. */
  waits(line: Line, threadId: string): boolean;
  /** An entry channel has this conversation open. */
  ofChannel(threadId: string): boolean;
  idleHours(line: Line): IdleHours;
  now?(): number;
}

export function createLineIdle(deps: LineIdleDeps) {
  const { on, lines, store, now = Date.now } = deps;
  let clock: ReturnType<typeof setInterval> | undefined;

  /** When something last happened in this session; Infinity while something keeps it, or while that cannot be known. */
  function usedAt(threadId: string): number {
    const registry = lines.registry(), line = registry?.lineOfThread(threadId), demands = deps.demands();
    if (!registry || !line || !demands) return Infinity;
    const at = { line: line.id, thread: threadId };
    if (deps.held(line.id) || demands.openFor(at) || deps.works(line.bot, threadId) || deps.asks(threadId) || deps.awaits(threadId) || deps.waits(line, threadId)) return Infinity;
    return Math.max(registry.sessionOf(threadId)?.openedAt ?? 0, registry.heldAt(line.id), store.taskByThread(line.bot, threadId)?.updatedAt ?? 0, demands.lastClosedFor(at));
  }
  function close(botId: string, threadId: string): void {
    const bot = store.bot(botId), task = store.taskByThread(botId, threadId);
    if (bot && task && !task.closedBy) store.setTaskClosedBy(botId, threadId, { botId, name: bot.name, at: now() });
  }
  function each<T>(all: readonly T[], act: (one: T) => void): void {
    for (const one of all) {
      try { act(one); } catch (error) { console.error(`work lines: a quiet session was not ended (${error instanceof Error ? error.name : "error"})`); }
    }
  }

  function sweep(): void {
    const registry = on() ? lines.registry() : null;
    if (!registry) return;
    each(registry.openFromOutside(), ({ thread, line: id }) => {
      const line = registry.line(id)!;
      if (deps.ofChannel(thread)) return;
      const hours = deps.idleHours(line);
      if (hours === "never" || usedAt(thread) + hours * HOUR > now()) return;
      registry.endSession(thread, "done");
      close(line.bot, thread);
    });
    // Ended, and stopped before its conversation was closed.
    each(store.bots.flatMap(({ id, tasks = [] }) => tasks.filter(({ closedBy, openedBy }) => !closedBy && (openedBy?.kind === "contact" || openedBy?.kind === "channel")).map(({ threadId }) => ({ id, threadId }))), ({ id, threadId }) => {
      if (registry.sessionOf(threadId)?.endedAt != null && !deps.ofChannel(threadId) && !deps.works(id, threadId)) close(id, threadId);
    });
  }

  return {
    usedAt,
    sweep,
    /** The first look is an hour later: what came while the server was down gets to its session before. */
    start(): void {
      clock ??= setInterval(() => { try { sweep(); } catch (error) { console.error(`work lines: could not look for quiet sessions (${error instanceof Error ? error.name : "error"})`); } }, HOUR);
      clock.unref?.();
    },
    stop(): void { clearInterval(clock); clock = undefined; },
  };
}

export type LineIdle = ReturnType<typeof createLineIdle>;
