// Start fresh: the next turn of a conversation opens a new engine session, with no earlier message. The messages stay on
// screen; a provider reads only what comes after the newest divider row, which lives on the active path so it survives a
// restart and an engine switch. The bot's instructions, skills, memory and settings are not touched.
import { prepared } from "./message-db.ts";
import type { Message, Store } from "./store.ts";

export function isFreshStart(message: Pick<Message, "kind" | "compaction">): boolean {
  return message.kind === "compaction" && message.compaction?.fresh === true;
}

/** The part of a conversation path a provider may read: everything after the newest divider. */
export function sinceFreshStart<T extends Pick<Message, "kind" | "compaction">>(path: readonly T[]): T[] {
  return path.slice(path.findLastIndex(isFreshStart) + 1);
}

/** Whether nothing tells any more what this conversation had read by then: it was deleted, cannot be read, or was started
 * fresh since, which cleared it (turn-taint.ts). Security: whoever asks takes that as having read outside content. */
export function readingLost(store: Pick<Store, "botByThread" | "groupByThread">, threadId: string, since: number, startedFresh: (threadId: string, since: number) => boolean): boolean {
  if (!store.botByThread(threadId) && !store.groupByThread(threadId)) return true;
  try { return startedFresh(threadId, since); } catch { return true; }
}

/** Asked of the saved rows, by their index: loading a conversation for it would hold each one a demand ever ran in. */
export const startedFreshSince = (threadId: string, since: number): boolean =>
  prepared("SELECT 1 FROM messages WHERE thread_id = ? AND at >= ? AND kind = 'compaction' AND json_extract(json, '$.compaction.fresh') = 1 LIMIT 1").get(threadId, since) !== undefined;

type FreshStartStore = Pick<Store, "activePath" | "appendMessage" | "patchTask" | "taskByThread">;

/** Writes the session state first: a divider with the old session still resumable would look fresh and not be. `rewound`
 * makes the next turn send sessionReset, so a process kept warm for this thread is closed rather than reused. */
export function startFresh(store: FreshStartStore, botId: string, threadId: string): Message | null {
  const task = store.taskByThread(botId, threadId);
  if (!task) return null;
  store.patchTask(botId, threadId, {
    rewound: true, resumeCursors: {}, appliedCompactionId: undefined, contextFloor: undefined, lastContextModel: undefined,
    ...(task.usage ? { usage: { ...task.usage, context: undefined } } : {}),
  });
  const path = store.activePath(threadId);
  const newest = path.at(-1);
  if (!newest || isFreshStart(newest)) return null;
  return store.appendMessage(threadId, {
    role: "bot", kind: "compaction",
    compaction: { summary: "", firstKeptId: "", foldedThroughId: newest.id, tokensBefore: 0, by: "person", fresh: true },
  });
}

/** Whether the engine process kept for a conversation still holds what the next turn will replace: the conversation the
 * person left with Start fresh or a rewind, or the full history a summary written since its last turn stands in for. */
export function engineSessionOutdated(store: Pick<Store, "activePath" | "taskByThread">, botId: string, threadId: string): boolean {
  const task = store.taskByThread(botId, threadId);
  if (!task || task.rewound === true) return Boolean(task);
  const summary = sinceFreshStart(store.activePath(threadId)).findLast((message) => message.kind === "compaction" && message.compaction);
  return summary !== undefined && summary.id !== task.appliedCompactionId;
}
