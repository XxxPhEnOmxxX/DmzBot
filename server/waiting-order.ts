// The order work waits for one of a bot's places in (bot-thread-limits.ts), and the one notice that it waits.

/** `urgent` and `dueAt` come from whoever asked for the work; `since` is when it arrived. */
export interface Waiting { urgent?: boolean; dueAt?: number; since: number; id: string }

export const WAIT_BECOMES_URGENT_MS = 60 * 60_000;

/** Urgent first, then the nearest deadline, then the oldest, then the id. Work that waited over an hour is urgent, due
 * when that hour ended: newer urgent work, with a deadline or without, never keeps passing it. */
export function compareWaiting(a: Waiting, b: Waiting, now: number): number {
  const [one, other] = [ranked(a, now), ranked(b, now)];
  return Number(other.urgent) - Number(one.urgent) || compare(one.dueAt, other.dueAt) || a.since - b.since || compare(a.id, b.id);
}

function ranked(wait: Waiting, now: number): { urgent: boolean; dueAt: number } {
  const dueAt = wait.dueAt ?? Infinity;
  if (now - wait.since <= WAIT_BECOMES_URGENT_MS) return { urgent: wait.urgent === true, dueAt };
  return { urgent: true, dueAt: Math.min(dueAt, wait.since + WAIT_BECOMES_URGENT_MS) };
}

const compare = <T extends number | string>(a: T, b: T): number => a < b ? -1 : a > b ? 1 : 0;

/** `thread`: the conversation the work runs in; `line`: its work line, null where it has none. */
export interface WorkWait { thread: string; line: string | null }

const MAX_TOLD = 10_000;
const told = new Set<string>();
const listeners = new Set<(wait: WorkWait) => void>();

export function onWorkWaiting(listener: (wait: WorkWait) => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** This piece of work's wait was told already: before a restart, for one. */
export function workWaitTold(id: string): void {
  told.add(id);
  if (told.size > MAX_TOLD) told.delete(told.values().next().value!);
}

/** Work found every place taken. Told once per `id`, however often its queue is looked at. */
export function noteWorkWaiting(id: string, wait: WorkWait): void {
  if (told.has(id)) return;
  workWaitTold(id);
  for (const listener of listeners) {
    try { listener(wait); }
    catch (error) { console.warn("waiting-order: a listener failed", error); }
  }
}
