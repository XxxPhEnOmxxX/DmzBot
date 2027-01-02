// What waits for the triggers of the channels (messengers/trigger-events.ts) becomes work of their bots: one run in the
// automations' queue for each batch, in a session of its own of a line that is of that trigger and place alone (ADR 0034).
// Security invariants: whether it may run is read again as it is handed over and at every start; and what fails is logged
// by name alone, since a message could carry what somebody wrote.
import type { AutomationPause } from "../../shared/routines.ts";
import type { MessengerTrigger, MessengerTriggers } from "../identity/messenger-triggers.ts";
import type { TriggerBatch, TriggerEvents } from "../messengers/trigger-events.ts";
import { personKeyOf } from "../person-key.ts";
import type { EventRunInput } from "../routine-events.ts";
import type { RoutineRun } from "../routines.ts";
import { savesOpen } from "../save-batch.ts";
import type { Store } from "../store.ts";
import { lineIntro } from "../work-lines/line-intro.ts";
import type { Line, NamedKey } from "../work-lines/lines.ts";
import { saidBefore, type TriggerContent, triggerNotice } from "./messenger-trigger-prompt.ts";
import { sessionTitle } from "./session-title.ts";
import type { WorkLinesHost } from "./work-lines-host.ts";

const RETRY_MS = 60_000;
const SOURCE = "messenger-trigger:";
/** A trigger's kind never changes, so the line says by itself that what it holds is of a channel that fell. */
const DOWN = `${SOURCE}down:`;
const LET_GO = "What this was to be done for no longer holds";
const ENDED = new Set<RoutineRun["status"]>(["completed", "failed", "missed", "cancelled"]);
const nameOf = (error: unknown): string => (error instanceof Error ? error.name : "error");

/** Security: of a trigger, and not of the group it is about, whose origin it shares with other lines. */
export const isTriggerLine = (line: Pick<Line, "origin" | "source"> | null | undefined): boolean => line?.origin === "group" && line.source.startsWith(SOURCE);
/** Of a channel that fell: nothing a group said is in it. */
export const isDownLine = (line: Pick<Line, "origin" | "source">): boolean => isTriggerLine(line) && line.source.startsWith(DOWN);
const triggerIdOf = (source: string): string => source.slice(source.startsWith(DOWN) ? DOWN.length : SOURCE.length);
/** The trigger whose work about a channel that fell this line holds; null for any other line. */
export const downTriggerOf = (line: Pick<Line, "origin" | "source">): string | null => (isDownLine(line) ? triggerIdOf(line.source) : null);

/** Whether a trigger opened this conversation, as the conversation itself says. */
export function openedByTrigger(store: Pick<Store, "botByThread" | "taskByThread">, threadId: string): boolean {
  const bot = store.botByThread(threadId);
  return bot !== undefined && bot !== null && store.taskByThread(bot.id, threadId)?.creationKey?.startsWith(SOURCE) === true;
}

/** What who answers for a trigger is to hear. */
export interface TriggerNotice { type: "failed" | "dropped"; trigger: string; name: string; bot: string; person: string }
type Run = Pick<RoutineRun, "id" | "botId" | "webhookId" | "batchRef" | "threadId" | "status">;

export interface TriggerWorkDeps {
  events: TriggerEvents;
  triggers: Pick<MessengerTriggers, "byId" | "firesAt">;
  channelName(channel: string): string | null;
  /** Why who answers for it may not run it now (messenger-trigger-authority.ts). */
  check(trigger: string): AutomationPause | undefined;
  runs: { enqueueWebhook(input: EventRunInput): { id: string }; cancelRun(id: string, reason: string): Promise<unknown>; runById(id: string): Run | undefined };
  lines: Pick<WorkLinesHost, "registry" | "refusal">;
  store: Pick<Store, "bot" | "botByThread" | "tasks" | "createTask" | "taskByThread" | "setTaskClosedBy" | "activePath">;
  refOf(space: string, id: string): string;
  /** Someone took this conversation over: its work ending does not close it. */
  kept(threadId: string): boolean;
  tell(news: TriggerNotice): void;
  /** The time zone of a person, by key. */
  zone?(person: string): string | undefined;
}

export function createTriggerWork({ events, triggers, channelName, check, runs, lines, store, refOf, kept, tell, zone }: TriggerWorkDeps) {
  let timer: ReturnType<typeof setTimeout> | undefined, started = false, stopped = false, retryAt = 0;
  /** Runs the server let go of, whose end is no failure. */
  const letGo = new Set<string>();

  const holding = ({ trigger, place }: TriggerBatch): MessengerTrigger | null => (check(trigger) === undefined && triggers.firesAt(trigger, place) ? triggers.byId(trigger) : null);
  /** The batch of a run that is of a trigger. */
  const batchOf = ({ batchRef }: Pick<Run, "batchRef">): TriggerBatch | null => (batchRef === undefined ? null : events.batch(batchRef));
  const keyOf = ({ id, bot, name, kind }: MessengerTrigger, place: string): NamedKey => ({ bot, origin: "group", source: `${kind === "down" ? DOWN : SOURCE}${id}`, ref: refOf("trigger-line", place), label: name });

  function leave(ids: readonly string[]): void {
    for (const id of ids) runs.cancelRun(id, LET_GO).catch((error: unknown) => { console.error(`channel triggers: could not cancel run ${id} (${nameOf(error)})`); });
  }

  /** What this run is for, while it may still be done. */
  function due(run: Run): { batch: TriggerBatch; trigger: MessengerTrigger } | null {
    const batch = batchOf(run), trigger = batch && holding(batch);
    if (batch && trigger && trigger.bot === run.botId) return { batch, trigger };
    if (batch) events.cancel({ batch: batch.id });
    letGo.add(run.id);
    return null;
  }

  function launch(batch: TriggerBatch): void {
    const { id, trigger } = batch, found = holding(batch);
    if (!found) return leave(events.cancel({ batch: id }));
    const run = runs.enqueueWebhook({ webhookId: trigger, webhookName: found.name, botId: found.bot, runOn: "computer", receivedAt: Date.now(), createdBy: personKeyOf(found.responsible), deliveryId: id, batchRef: id }).id;
    events.queued(id, run);
    const now = runs.runById(run);
    if (now && ENDED.has(now.status)) over(now);
  }

  function news(type: TriggerNotice["type"], id: string): void {
    const found = triggers.byId(id);
    if (found) tell({ type, trigger: id, name: found.name, bot: found.bot, person: personKeyOf(found.responsible) });
  }

  function schedule(): void {
    clearTimeout(timer);
    if (!started || stopped) return;
    const next = events.nextDue();
    if (next === null && !retryAt) return;
    timer = setTimeout(pass, Math.max(0, Math.max(next ?? 0, retryAt) - Date.now()));
    timer.unref?.();
  }

  function pass(): void {
    retryAt = 0;
    try {
      for (const batch of events.due()) {
        try { launch(batch); }
        catch (error) {
          console.error(`channel triggers: work of ${batch.trigger} waits, the queue did not take it (${nameOf(error)})`);
          retryAt = Date.now() + RETRY_MS;
        }
      }
      for (const id of events.toTell()) news("dropped", id);
      schedule();
    } catch (error) {
      console.error(`channel triggers: could not look at what is due (${nameOf(error)})`);
      clearTimeout(timer);
      if (!stopped) { timer = setTimeout(pass, RETRY_MS); timer.unref?.(); }
    }
  }

  function close(threadId: string, status: RoutineRun["status"]): void {
    const line = lines.registry()?.lineOfThread(threadId);
    if (!line || !isTriggerLine(line) || kept(threadId)) return;
    lines.registry()!.endSession(threadId, status === "completed" ? "done" : status === "cancelled" ? "cancelled" : "failed");
    const bot = store.bot(line.bot), task = store.taskByThread(line.bot, threadId);
    if (bot && task && !task.closedBy) store.setTaskClosedBy(bot.id, threadId, { botId: bot.id, name: bot.name, at: Date.now() });
  }

  // Noted only after the queue's own file says the run is over (save-batch.ts writes it as the pass returns). A stop
  // before that runs it again, and a conversation closed by then would have another opened for a work that has nothing.
  function over(run: Run): void {
    if (!savesOpen()) return noteOver(run);
    queueMicrotask(() => {
      try { noteOver(run); }
      catch (error) { console.error(`channel triggers: could not note the end of run ${run.id} (${nameOf(error)})`); }
    });
  }

  function noteOver({ id, status, threadId, webhookId }: Run): void {
    // Noted last: a stop in the middle leaves the run as running, and the start of the server ends it again.
    if (threadId) close(threadId, status);
    if (!letGo.delete(id) && (status === "failed" || status === "missed") && webhookId !== undefined) news("failed", webhookId);
    events.ended(id);
    schedule();
  }

  /** The same conversation when it is asked again for the same work. */
  function open({ id, place }: TriggerBatch, trigger: MessengerTrigger): string {
    const registry = lines.registry(), bot = store.bot(trigger.bot), creationKey = `${SOURCE}${id}`;
    if (!registry) throw lines.refusal();
    if (!bot) throw new Error("The bot of this trigger is gone.");
    const tasks = store.tasks(bot.id);
    const task = tasks.find((one) => one.creationKey === creationKey && !one.closedBy)
      // Of a subject and of no person: who only talks with the bot does not find it (host/conversation-person.ts).
      ?? store.createTask(bot.id, sessionTitle(trigger.name, Date.now(), tasks.map(({ title }) => title), zone?.(personKeyOf(trigger.responsible))), false, undefined, { kind: "channel", botId: bot.id, name: bot.name, at: Date.now() }, undefined, undefined, undefined, undefined, creationKey);
    if (!task) throw new Error("The conversation of this trigger could not be opened.");
    registry.startSession(keyOf(trigger, place), task.threadId);
    return task.threadId;
  }

  /** Every answer is null, or false, for a run that is of no trigger. */
  const takes = ({ batchRef }: Pick<Run, "batchRef">): boolean => batchRef?.startsWith("mt_") === true;

  return {
    takes,
    /** Once the queue is there: settles what a stop left behind, and starts the clock. */
    start(): void {
      started = true;
      for (const id of events.running()) {
        const run = runs.runById(id);
        if (!run) events.ended(id); else if (ENDED.has(run.status)) over(run);
      }
      pass();
    },
    stop(): void { stopped = true; clearTimeout(timer); },
    /** Something was added, or what a trigger depends on is no longer as it was. */
    changed(): void {
      if (!started || stopped) return;
      clearTimeout(timer);
      timer = setTimeout(pass, 0);
      timer.unref?.();
    },
    cancelQueued(trigger: string): void { leave(events.cancel({ trigger })); schedule(); },
    /** The same, of all that was about one place. */
    cancelAt(place: string): void { leave(events.cancel({ place })); schedule(); },

    /** The conversation a run works in; null when there is to be none, and nothing was opened. */
    threadOf(run: Run): string | null {
      if (!takes(run)) return null;
      try { const found = due(run); return found && open(found.batch, found.trigger); }
      catch (error) { console.error(`channel triggers: no conversation for run ${run.id} (${nameOf(error)})`); return null; }
    },
    /** What the run is told as it starts, and the same words if it starts again. */
    prompt(run: Run): string | null {
      const found = takes(run) && run.threadId ? due(run) : null, registry = lines.registry();
      if (!found || !registry) return null;
      const { batch, trigger } = found;
      // The server may have stopped between the queue taking it and that being written.
      events.queued(batch.id, run.id);
      const work = events.begin(batch.id);
      if (!work) return saidBefore(store.activePath(run.threadId!));
      return triggerNotice({ name: trigger.name, channel: channelName(trigger.channel) ?? "", instructions: trigger.instructions, contents: work.contents as { at: number; content: TriggerContent }[], more: work.more, intro: lineIntro(registry, run.threadId!) });
    },
    /** Every change of a run; whether it was one of these. */
    runChanged(run: Run): boolean {
      if (!takes(run)) return false;
      if (!stopped && ENDED.has(run.status)) over(run);
      return true;
    },
    /** Where it works or would, with nothing opened. */
    whereTo(run: Run): { thread: string } | { key: NamedKey } | null {
      if (!takes(run)) return null;
      if (run.threadId) return { thread: run.threadId };
      const batch = batchOf(run), trigger = batch && triggers.byId(batch.trigger);
      return batch && trigger ? { key: keyOf(trigger, batch.place) } : null;
    },
    /** Whether this conversation is of the work of a trigger of a group, which runs as a turn of that group does (spec
     * 2026-12-27-99, section 5). Security: what cannot be read is held to that. Its own conversation says it is a
     * trigger's, so one that cannot be read elsewhere is not taken for someone's. */
    confinedOf(threadId: string): boolean {
      try {
        if (!openedByTrigger(store, threadId)) return false;
        const line = lines.registry()?.lineOfThread(threadId);
        return !line || !isTriggerLine(line) || triggers.byId(triggerIdOf(line.source))?.kind !== "down";
      } catch { return true; }
    },
    /** The line a conversation of a trigger works in, and the group it is about, while the trigger still watches it; null
     * for a conversation of no trigger. */
    lineOf(threadId: string): { line: string; trigger: string; group: string | null } | null {
      const line = lines.registry()?.lineOfThread(threadId);
      if (!line || !isTriggerLine(line)) return null;
      const trigger = triggerIdOf(line.source), group = triggers.byId(trigger)?.groups.find((one) => refOf("trigger-line", one) === line.ref);
      return { line: line.id, trigger, group: group !== undefined && triggers.firesAt(trigger, group) ? group : null };
    },
    /** The line of each group a trigger watches; null where no work of it was done. */
    linesOf(id: string): (string | null)[] {
      const trigger = triggers.byId(id), registry = lines.registry();
      return trigger && registry ? trigger.groups.map((group) => registry.lineAt(keyOf(trigger, group))?.id ?? null) : [];
    },
    /** The person key of whom this conversation's asks are for; null when no trigger opened it. */
    authorOf(threadId: string): string | null {
      const line = lines.registry()?.lineOfThread(threadId), trigger = line && isTriggerLine(line) ? triggers.byId(triggerIdOf(line.source)) : null;
      return trigger && personKeyOf(trigger.responsible);
    },
  };
}
export type TriggerWork = ReturnType<typeof createTriggerWork>;
