// Where an automation's runs report: the chat a routine chose, else the bot's main chat; every outside event, into a
// chat of its own.
import type { Routine, RoutineRun } from "./routines.ts";
import { threadTitleFrom, type Store, type TaskRecord } from "./store.ts";

export interface AutomationDestinationDeps {
  store: Pick<Store, "bot" | "createTask" | "messagesFor" | "taskByThread">;
  mainThread(botId: string): string | undefined;
  /** Server mode: whether this conversation is the one person's a report may reach now. It carries what the run read, so
   * for a routine with a home that is its person's, and for any other the bot's owner's: no one else's, the one of whoever
   * owned the bot before included. */
  ownersChat?(botId: string, threadId: string, routine?: Routine): boolean;
  /** Server mode: the person whose private chat a routine lives in, and who a chat opened for its results is recorded as. */
  homes?: { home(routine: Routine): string | null; opened(threadId: string, person: string): void };
  runs(): readonly Pick<RoutineRun, "webhookId" | "routineId" | "botId" | "resultsThreadId" | "report">[];
}

function available(task: TaskRecord | null | undefined | ""): task is TaskRecord {
  return Boolean(task && !task.routineRunId && !task.archivedAt && !task.closedBy);
}

function lastPostedThread(runs: ReturnType<AutomationDestinationDeps["runs"]>, routineId: string, botId: string): string | undefined {
  const report = runs.find((run) => run.routineId === routineId && run.botId === botId && run.report?.state === "posted")?.report;
  return report?.state === "posted" ? report.threadId : undefined;
}

function legacyResultsThread(routineName: string, task: Pick<TaskRecord, "title">): boolean {
  return task.title.endsWith(" · Results") || task.title === threadTitleFrom(`${routineName} · Results`);
}

/** The chat a routine opened for its own results, which no person has written in. */
export function isOwnResultsChat(routineName: string, task: Pick<TaskRecord, "title" | "askedAt">): boolean {
  return legacyResultsThread(routineName, task) && task.askedAt === undefined;
}

export function createAutomationDestinations(deps: AutomationDestinationDeps) {
  const { store } = deps;
  const reaches = (botId: string, task: TaskRecord | null | undefined | "", routine?: Routine): task is TaskRecord =>
    available(task) && deps.ownersChat?.(botId, task.threadId, routine) !== false;
  const chatOfItsOwn = (botId: string, name: string, person?: string) => {
    return store.createTask(botId, `${name} · Results`, false, undefined, undefined, undefined, undefined, undefined,
      person ? (created) => deps.homes?.opened(created.threadId, person) : undefined)?.threadId;
  };
  function isAvailable(botId: string, threadId: string, routine?: Routine): boolean {
    const bot = store.bot(botId);
    return Boolean(bot && !bot.hidden && reaches(botId, store.taskByThread(botId, threadId), routine));
  }
  return {
    isAvailable,
    postThread(trigger: { botId: string; resultsThreadId?: string }, forceNew: boolean): string | undefined {
      const previous = trigger.resultsThreadId ? store.taskByThread(trigger.botId, trigger.resultsThreadId) : undefined;
      return !forceNew && reaches(trigger.botId, previous) ? previous.threadId : store.createTask(trigger.botId, "Updates", false)?.threadId;
    },
    canChooseEventThread(botId: string, threadId: string): boolean {
      return isAvailable(botId, threadId);
    },
    routine(routine: Routine, forceNew: boolean): { threadId: string; main?: true; previous?: true } | undefined {
      const bot = store.bot(routine.botId);
      const home = deps.homes?.home(routine) ?? undefined;
      const chosen = !forceNew && routine.resultsThreadId && bot && !bot.hidden ? store.taskByThread(bot.id, routine.resultsThreadId) : undefined;
      const main = bot && !bot.hidden ? deps.mainThread(bot.id) : undefined;
      const mainAllowed = main && (!home || deps.ownersChat?.(routine.botId, main, routine) !== false);
      if (reaches(routine.botId, chosen, routine)) return { threadId: chosen.threadId };
      if (!forceNew && !routine.resultsThreadId && bot && !bot.hidden) {
        const id = routine.lastReportedThreadId ?? lastPostedThread(deps.runs(), routine.id, bot.id);
        const task = id ? store.taskByThread(bot.id, id) : undefined;
        if (reaches(bot.id, task, routine)) return { threadId: task.threadId, previous: true };
      }
      if (mainAllowed) return { threadId: main, main: true };
      const madeIn = home && routine.sourceThreadId && bot && !bot.hidden ? store.taskByThread(bot.id, routine.sourceThreadId) : undefined;
      if (reaches(routine.botId, madeIn, routine)) return { threadId: madeIn.threadId };
      const threadId = deps.ownersChat && bot && !bot.hidden ? chatOfItsOwn(routine.botId, routine.name, home) : undefined;
      return threadId ? { threadId } : undefined;
    },
    event({ webhookId, webhookName, botId }: { webhookId: string; webhookName: string; botId: string; eventSource?: "app" | "wait"; waitSetBy?: "owner" | "person" }): string | undefined {
      const bot = store.bot(botId);
      if (!bot || bot.hidden) return undefined;
      const history = deps.runs().filter((run) => run.webhookId === webhookId && run.botId === botId);
      const earlier = lastPostedThread(history, webhookId, botId) ?? history.find((run) => run.resultsThreadId)?.resultsThreadId;
      const kept = earlier ? store.taskByThread(botId, earlier) : undefined;
      const lines = reaches(botId, kept) ? store.messagesFor(kept.threadId) : undefined;
      const stillItsOwn = kept && lines && (legacyResultsThread(webhookName, kept) || lines.some((line) => line.automation?.routineId === webhookId));
      return stillItsOwn ? kept.threadId : chatOfItsOwn(botId, webhookName);
    },
  };
}
