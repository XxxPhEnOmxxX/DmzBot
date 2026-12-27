// Which of a bot's running turns take one of its places. Work does; an answer in a conversation never waits for one and
// holds none, so nobody who talks to a bot waits for work it does for someone else.
import { takesPlace, type TurnPlace } from "../bot-thread-limits.ts";
import { oldestThread } from "../main-thread.ts";
import { busyThreads } from "../thread-lookup.ts";
import { noteWorkWaiting } from "../waiting-order.ts";

interface PlacedThread { threadId: string; createdAt: number; busy?: boolean; archivedAt?: number; routineRunId?: string; openedBy?: object }

export interface TurnPlacesDeps<T extends PlacedThread> {
  tasks(botId: string): readonly T[];
  claimed: { has(threadId: string): boolean };
  /** A burst's own thread: it runs outside the bot's places altogether. */
  laneOwned(threadId: string): boolean;
  ownersChat(botId: string, threadId: string): boolean;
  mainThread(botId: string): string | undefined;
  /** The person whose own conversation this is, or null. */
  personOf(threadId: string): string | null;
  /** A conversation whose every turn answers someone waiting for it. */
  answers?(threadId: string): boolean;
  limit(botId: string): number;
}

export function createTurnPlaces<T extends PlacedThread>(deps: TurnPlacesDeps<T>) {
  /** The oldest open conversation a person of a shared bot started: their main chat with it. */
  const mainOf = (botId: string, person: string): string | undefined =>
    oldestThread(deps.tasks(botId).filter((task) => !task.openedBy && !task.routineRunId && task.archivedAt === undefined && deps.personOf(task.threadId) === person));

  function placeOf(botId: string, threadId: string): TurnPlace {
    if (deps.answers?.(threadId) || threadId === deps.mainThread(botId)) return "reply";
    const person = deps.ownersChat(botId, threadId) ? null : deps.personOf(threadId);
    return person !== null && mainOf(botId, person) === threadId ? "reply" : "work";
  }

  const holds = (botId: string, task: T): boolean => !deps.laneOwned(task.threadId) && takesPlace(placeOf(botId, task.threadId));

  /** Whether a turn must wait for a place: one in `threadId`, or work of no conversation in particular. */
  function full(botId: string, threadId?: string): boolean {
    if (threadId !== undefined && (deps.laneOwned(threadId) || !takesPlace(placeOf(botId, threadId)))) return false;
    return busyThreads(deps.tasks(botId), deps.claimed, (task) => holds(botId, task)) >= deps.limit(botId);
  }

  return {
    placeOf,
    full,
    /** The conversations whose turns have the bot's places now. */
    holding: (botId: string): T[] => deps.tasks(botId).filter((task) => (task.busy || deps.claimed.has(task.threadId)) && holds(botId, task)),
    /** `full` for one queued message, telling once that it waits. What another bot asked for is work in any conversation. */
    waits(botId: string, threadId: string, queued: { messageId: string; peerAsk?: unknown }): boolean {
      if (!full(botId, queued.peerAsk ? undefined : threadId)) return false;
      noteWorkWaiting(queued.messageId, { thread: threadId, line: null });
      return true;
    },
  };
}
