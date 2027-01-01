// Deleting a conversation takes what quotes it (what a bot asked for there: connection-requests.json) and the record of what
// ran for it (runtime.db, bursts.db) before the conversation itself: they are other files, with no transaction in common. When that record cannot go nothing is deleted, and the delete can be
// asked again; a server that dies in between leaves a conversation whose next delete ends it.
import type { BurstManager } from "../burst/manager.ts";
import type { ConnectionRequests } from "../connection-requests.ts";
import type { Coordinator } from "../coordinator.ts";
import type { RoutineManager } from "../routines.ts";
import { serverLine } from "../server-lines.ts";
import type { Store } from "../store.ts";

export interface DeletedRunsDeps {
  store: Pick<Store, "threadsGoing" | "appendMessage" | "botByThread" | "groupByThread">;
  coordinator: Pick<Coordinator, "stopWaitedFor" | "forgetThreads">;
  bursts: Pick<BurstManager, "forgetThreads">;
  connectionRequests: Pick<ConnectionRequests, "forgetThreads">;
  routines: Pick<RoutineManager, "forgetTriggerFailures">;
  language(threadId: string): string | undefined;
  /** What else keeps something of a conversation outside it, gone before it is (link-notes.ts, person-inbox.ts). */
  also?: ReadonlyArray<{ forgetThreads(threadIds: readonly string[]): void }>;
}

export function createDeletedRuns({ store, coordinator, bursts, connectionRequests, routines, language, also = [] }: DeletedRunsDeps) {
  /** The other bot's conversation says why its work stopped. Security: never of which conversation, nor who deleted it. */
  function told(stopped: readonly { threadId: string }[]): void {
    for (const { threadId } of stopped) {
      if (!store.botByThread(threadId) && !store.groupByThread(threadId)) continue;
      try {
        store.appendMessage(threadId, { role: "bot", kind: "activity", tool: { name: `notice: ${serverLine(language(threadId), "server.teammates.sourceDeleted")}`, ok: true } });
      } catch (error) { console.error(`deleted runs: not said (${error instanceof Error ? error.name : "error"})`); }
    }
  }

  const before = store.threadsGoing;
  store.threadsGoing = (threadIds) => {
    connectionRequests.forgetThreads(threadIds);
    told(coordinator.forgetThreads(threadIds));
    bursts.forgetThreads(threadIds);
    for (const one of also) one.forgetThreads(threadIds);
    routines.forgetTriggerFailures(threadIds);
    before(threadIds);
  };

  return {
    /** Their bot is about to be deleted, and its turns are stopped first: what they wait for ends for that reason. */
    stopping: (threadIds: readonly string[]): void => { told(coordinator.stopWaitedFor(threadIds)); },
  };
}
