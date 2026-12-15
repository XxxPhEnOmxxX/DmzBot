// Which turns on a Cloud home may use the Mac lent to it, read from the harness's own records (server/cloud-lending.ts
// decides), and the plain words a turn that can't is told. A room member turn acts for the person's line that started
// its run, for that turn generation alone, while the run lasts.
import { cloudHomeLendingRefusal, cloudHomeOwnTurnRefusal, type CloudLendingRefusal, type CloudLendingTurn } from "../cloud-lending.ts";
import type { RoutineRun } from "../routines.ts";
import type { Message, Store } from "../store.ts";
import type { RoomRun } from "./acting-person.ts";

type Turn = { botId: string; threadId: string; generation: string };

export interface CloudLendingTurnsDeps {
  store: Pick<Store, "botByThread" | "groupByThread" | "messagesFor" | "taskByThread" | "setTaskOpenedBy">;
  /** The one-on-one request a conversation's turns answer (index.ts directRequestOwners). */
  directRequest(threadId: string): CloudLendingTurn["request"];
  threadStarter(threadId: string): string | undefined;
  ownerPerson(person: string | undefined): boolean;
  cardAnswerer: CloudLendingTurn["cardAnswerer"];
  activeRoutineRun(threadId: string): RoutineRun | null;
  ownerStartedRun(runId: string): boolean;
  routineRunIsOwners(run: RoutineRun, botId: string, threadId: string): boolean;
}

export function createCloudLendingTurns(deps: CloudLendingTurnsDeps) {
  const { store } = deps;
  /** Each room member turn's generation, while its run lasts: the harness's own record of which line started it. */
  const roomTurnOperations = new Map<string, RoomRun>();

  /** A room member turn's request: the line its run answers, for this generation alone, stopped once the run is. */
  function roomTurnRequest(generation: string): CloudLendingTurn["request"] {
    const operation = roomTurnOperations.get(generation);
    return operation?.requestMessageId ? { messageId: operation.requestMessageId, generations: new Set([generation]), stopped: operation.cancelled } : undefined;
  }

  function cloudLendingTurn(capability: Turn): CloudLendingTurn {
    return {
      request: store.groupByThread(capability.threadId) ? roomTurnRequest(capability.generation) : deps.directRequest(capability.threadId),
      generation: capability.generation,
      thread: store.messagesFor(capability.threadId),
      starters: cloudThreadStarters(capability.threadId),
      reportsFromOthers: store.messagesFor(capability.threadId).some(cloudReportFromOthers),
      botOpened: cloudBotOpened(capability.threadId),
      openedForOwner: openedForOwner(capability.threadId),
      ownerPerson: deps.ownerPerson,
      cardAnswerer: deps.cardAnswerer,
      routineRun: () => {
        const run = deps.activeRoutineRun(capability.threadId);
        if (!run || run.threadId !== capability.threadId || store.taskByThread(capability.botId, capability.threadId)?.routineRunId !== run.id) return null;
        return {
          triggerSource: run.triggerSource ?? (run.manual ? "manual" : "schedule"),
          ownerStarted: deps.ownerStartedRun(run.id),
          ownerAuthored: deps.routineRunIsOwners(run, capability.botId, capability.threadId),
        };
      },
    };
  }

  /** Whether this conversation may reach the lent computer, as the judge reads it. */
  function conversationGate(capability: Turn, judge: typeof cloudHomeLendingRefusal = cloudHomeLendingRefusal): CloudLendingRefusal | null {
    return judge(cloudLendingTurn(capability));
  }

  function cloudLendingRefusal(capability: Turn): CloudLendingRefusal | "memory-changed" | "memory-changed-here" | null {
    return conversationGate(capability);
  }

  /** What the owner's phones take: every gate, with work handed on for the owner not counting as the owner's. */
  function cloudOwnTurnRefusal(capability: Turn): CloudLendingRefusal | "memory-changed" | null {
    return conversationGate(capability, cloudHomeOwnTurnRefusal);
  }

  /** A bot opened this conversation (a hand-off's work thread, one a bot started itself, a Chief's notices). */
  function cloudBotOpened(threadId: string): boolean {
    const bot = store.botByThread(threadId);
    return Boolean(bot && store.taskByThread(bot.id, threadId)?.openedBy);
  }

  /** Opened by a turn that could itself use the lent computer, with nothing handed in since but work from turns like it. */
  function openedForOwner(threadId: string): boolean {
    const bot = store.botByThread(threadId);
    return Boolean(bot && store.taskByThread(bot.id, threadId)?.openedBy?.forOwner);
  }

  /** Work handed into this conversation by a turn that could not hand on the lent computer: it no longer counts as the
   * owner's, whatever is handed in later. */
  function handedInUnproven(threadId: string): void {
    const bot = store.botByThread(threadId);
    const task = bot && store.taskByThread(bot.id, threadId);
    if (!bot || !task?.openedBy?.forOwner) return;
    const { forOwner: _cleared, ...openedBy } = task.openedBy;
    store.setTaskOpenedBy(bot.id, threadId, openedBy);
  }

  function cloudThreadStarters(threadId: string): (string | undefined)[] {
    const room = store.groupByThread(threadId);
    return [deps.threadStarter(threadId), ...(room && room.threadId !== threadId ? [deps.threadStarter(room.threadId)] : [])];
  }

  /** A webhook's post or a routine's line: never the owner's own words. */
  function cloudReportFromOthers(line: Message): boolean {
    return Boolean(line.webhookPost || line.automation?.routineId || (line.kind === "routine.run" && line.routineRun?.routineId));
  }

  return {
    cloudLendingTurn, cloudLendingRefusal, handedInUnproven, cloudOwnTurnRefusal,
    /** A room member turn of this run started: its generation acts for the line the run answers. */
    roomTurnStarted(generation: string, run: RoomRun): void { roomTurnOperations.set(generation, run); },
    /** The run ended: none of its turn generations act for anyone any more. */
    roomTurnEnded(run: RoomRun): void { for (const [generation, owner] of roomTurnOperations) if (owner === run) roomTurnOperations.delete(generation); },
    /** The run a room member turn generation belongs to, while it lasts (server/host/acting-person.ts reads whom it acts for). */
    roomRun: (generation: string): RoomRun | undefined => roomTurnOperations.get(generation),
  };
}
