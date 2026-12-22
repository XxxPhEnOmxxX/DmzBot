// What a person's Stop in a room ends: the run going there, and whatever waits behind it that is their own or nobody's.
// Work another person has waiting there goes on, and starts as soon as the stopped run lets go of the room. Whoever
// manages bots ends all of it, as does Stop in a room only one person reads. Whether they may stop the run going at all is
// decided before this (run-owner.ts); a stop the system makes (a watchdog, a provider change) never asks here.
import type { HandoffView } from "../coordinator.ts";
import { linePerson, runningRoomRun, type Actor, type Line, type RoomOperation } from "./run-owner.ts";

export type RoomStopOperation = RoomOperation & {
  requestMessageId?: string;
  /** The handed-on work this run does. */
  workId?: string;
};
export type RoomStopWork = Pick<HandoffView, "id" | "threadId" | "status" | "cards">;

export interface RoomStopReach {
  run(operation: RoomStopOperation): boolean;
  work(id: string): boolean;
  /** The cards that other people's waiting work still needs answered. */
  keptCards: ReadonlySet<string>;
}

export interface RoomStopDeps {
  /** More than one person reads this conversation. */
  shared(threadId: string): boolean;
  operations(groupId: string): Iterable<RoomStopOperation> | undefined;
  /** Work not over yet, wherever it is. */
  work(): readonly RoomStopWork[];
  /** Whom the chain this work belongs to began with (turn-actor.ts workActorOf). */
  workOwner(id: string): string | null;
  lines(threadId: string): readonly Line[];
}

export function createRoomStop(deps: RoomStopDeps) {
  const runOwner = (operation: RoomStopOperation): string | null => {
    const run = runningRoomRun([operation], operation.threadId);
    const messageId = run?.messageId ?? operation.requestMessageId;
    return run?.person ?? linePerson(deps.lines(operation.threadId).find((line) => line.id === messageId))?.person ?? null;
  };
  return {
    /** Read before anything is cancelled; undefined when this Stop ends everything there. */
    reach(groupId: string, threadId: string, by: Actor): RoomStopReach | undefined {
      if (by.admin || !deps.shared(threadId)) return undefined;
      const theirs = (owner: string | null) => owner === null || owner === by.person;
      // Runs go one at a time, so the first live one is the one going.
      const [going, ...behind] = [...(deps.operations(groupId) ?? [])].filter((operation) => operation.threadId === threadId && !operation.cancelled);
      const keptRuns = new Set(behind.filter((operation) => !theirs(runOwner(operation))));
      const waitingWork = new Set(behind.flatMap((operation) => operation.workId ?? []));
      const kept = deps.work().filter((work) => {
        if (work.threadId !== threadId || work.id === going?.workId) return false;
        const atWork = (work.status === "source" || work.status === "running") && !waitingWork.has(work.id);
        return !atWork && !theirs(deps.workOwner(work.id));
      });
      const keptWork = new Set(kept.map((work) => work.id));
      return {
        run: (operation) => !keptRuns.has(operation),
        work: (id) => !keptWork.has(id),
        keptCards: new Set(kept.flatMap((work) => work.cards ?? [])),
      };
    },
  };
}
