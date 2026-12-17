// Where a routine lives on a Team Cloud (docs/team-cloud.md "Routines") and on a server (ADR 0011, item 2.1). One for a member's own DmzBot, or that names
// someone's private chat (the chat it was made in or the one it reports into), is that person's alone, as the chat is;
// any other routine is its place's (the bot's, or its group chat's). The chat a routine opened for its own results is
// not a place the person chose, so it does not make the routine theirs.
import { isOwnResultsChat, legacyResultsThread } from "./automation-destinations.ts";
import type { TaskRecord } from "./store.ts";

export interface RoutinePlace {
  botId?: unknown;
  name?: unknown;
  sourceThreadId?: unknown;
  resultsThreadId?: unknown;
  /** Only a run has these: the routine, webhook or app trigger it is of, and the conversation it ran in. */
  routineId?: unknown;
  threadId?: unknown;
}

export interface RoutineHomeDeps {
  /** The person a conversation is private to, else null (audience.ts). */
  privateTo(threadId: string): string | null;
  task(botId: string, threadId: string): Pick<TaskRecord, "title" | "askedAt"> | null | undefined;
  /** The person whose own DmzBot this is, else null. */
  ownBot?(botId: string): string | null;
  /** Server mode: whether this is the bot owner's own private chat. A results chat that is not was opened for the
   * routine's author (host/automation-person.ts), and answering in it leaves the routine where it lives. */
  ownersChat?(botId: string, threadId: string): boolean;
}

const id = (value: unknown): string | null => (typeof value === "string" && value ? value : null);

/** The person whose private chat the routine lives in; null for one of a shared place. */
export function routineHome(routine: RoutinePlace, deps: RoutineHomeDeps): string | null {
  const own = typeof routine.botId === "string" ? deps.ownBot?.(routine.botId) : null;
  if (own) return own;
  // A run carries its conversation's words: in a chat opened for the automation's author, it is that person's alone,
  // though the automation itself stays listed where it lives.
  const at = typeof routine.routineId === "string" ? id(routine.threadId) ?? id(routine.resultsThreadId) : null;
  const ran = at ? deps.privateTo(at) : null;
  if (ran && deps.ownersChat?.(routine.botId as string, at!) === false) return ran;
  const source = id(routine.sourceThreadId);
  const made = source ? deps.privateTo(source) : null;
  if (made) return made;
  const results = id(routine.resultsThreadId);
  if (!results) return null;
  const task = typeof routine.botId === "string" ? deps.task(routine.botId, results) : null;
  const name = typeof routine.name === "string" ? routine.name : "";
  if (task && isOwnResultsChat(name, task)) return null;
  if (task && legacyResultsThread(name, task) && deps.ownersChat?.(routine.botId as string, results) === false) return null;
  return deps.privateTo(results);
}
