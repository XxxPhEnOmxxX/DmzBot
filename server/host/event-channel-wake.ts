// The clock of the entry channels: when a batch's wait is over it becomes one run in the routine queue, which keeps a
// subject's turns apart and in order. The channels' file holds the batch until that run ends for good.
import type { SlotFilling } from "../../shared/event-channel-edits.ts";
import type { ChannelLack, ChannelPause } from "../../shared/event-channel-view.ts";
import type { AutomationPause } from "../../shared/routines.ts";
import type { ReadyBatch } from "../event-channels/batches.ts";
import type { PollFailure } from "../event-channels/poll-failed.ts";
import { botSignals } from "../event-channels/signals.ts";
import type { FullWhy } from "../event-channels/receipts.ts";
import type { Applied, Channel, ChannelGroups, EventChannels } from "../event-channels/store.ts";
import type { EventRunInput } from "../routine-events.ts";
import type { RoutineRun } from "../routines.ts";
import { type AutomationItem, type AutomationSource, savedPause } from "./automation-authority.ts";
import { channelNotice, heardNotice, type HeardMessage } from "./event-channel-prompt.ts";
import type { EventChannelThreads } from "./event-channel-thread.ts";

const SWEEP_MS = 60 * 60_000;
/** The queue refused a run, or the file could not be read. */
const RETRY_MS = 60_000;
/** How long a turn may wait on a person before the author hears that the subject is stopped. */
const STALLED_MS = 5 * 60_000;
/** A bot whose run just ended is still settling its turn. */
const SETTLING_MS = 1_000;
const ENDED = new Set<RoutineRun["status"]>(["completed", "failed", "missed", "cancelled"]);
/** Security invariant: what fails is logged by name alone, since a message could carry an event. */
const nameOf = (error: unknown): string => (error instanceof Error ? error.name : "error");
const NOT_READY: ChannelPause = "not-ready";
const LEFT_BEHIND = "A later event ended this notice before it started";

/** What the author of a channel is to hear. `missed`: what a pause kept back, once the channel is on again. `waiting`:
 * subjects no bot of their group is free for; `crowded`: notices lost because too many already wait; `joined`: bots that
 * came into a team, and get its subjects from now on. `poll-late`: `rounds` of its own went by while it waited for its turn. `unanswered`: a
 * question was withdrawn and no rule took it. `taken`: someone
 * else answers for it now, and its former author hears; `not-ready`: it stays paused for what it lacks. */
export type ChannelNews = { channel: string } & ({ type: "held"; why: FullWhy; count: number } | { type: "missed"; woken: number; left: number } | { type: "waiting"; count: number } | { type: "crowded"; count: number } | { type: "joined"; slot: string; bots: string[] } | { type: "stalled"; bot: string; thread: string; /** What it stopped to ask to use, when that is known. */ tool?: string } | { type: "failed"; bot: string } | { type: "unanswered"; bot: string; thread: string }
  | { type: "poll-failing"; why: PollFailure; paused: boolean } | { type: "poll-late"; rounds: number } | { type: "taken"; previous: string } | { type: "not-ready" });

export interface EventChannelWakeDeps {
  channels: EventChannels;
  threads: Pick<EventChannelThreads, "open" | "turnEnded" | "settle">;
  runs: { enqueueWebhook(input: EventRunInput): { id: string }; cancelRun(id: string, reason: string): Promise<unknown>; runById(id: string): Pick<RoutineRun, "status" | "asked"> | undefined };
  /** Why this channel's author may not run it, asked right before; it is paused by then. */
  check(channel: string): AutomationPause | undefined;
  conversation(threadId: string): { messages: readonly HeardMessage[]; said(prompt: string): boolean };
  /** Who is in a slot, as it is now. */
  members(filling: SlotFilling): readonly string[];
  /** What keeps the channel from being turned on in this person's name. */
  ready(channel: Channel, author: string, to: "on"): ChannelLack[];
  /** Whether a bot could take a subject of this slot now. */
  botNow: ChannelGroups["now"];
  tell(news: ChannelNews): void;
}

export function createEventChannelWake({ channels, threads, runs, check, conversation, members, ready, botNow, tell }: EventChannelWakeDeps) {
  let timer: ReturnType<typeof setTimeout> | undefined, started = false, stopped = false, sweepAt = 0;
  let refused: { batches: ReadyBatch[]; at: number } | null = null;
  /** Runs that wait on a person, each with its clock. One stays here after it was told, until the wait ends. */
  const asking = new Map<string, ReturnType<typeof setTimeout>>();

  const ended = (run: string) => { const found = runs.runById(run); return found !== undefined && ENDED.has(found.status); };
  const botOf = (channel: Channel, slot: string): string | null => { const filling = channel.slots[slot]; return filling && "bots" in filling && filling.bots.length === 1 ? filling.bots[0]! : null; };
  /** One bot alone in a list is no group: its notices wait in the queue, as they always did. */
  const groups: ChannelGroups = {
    members: (channel, slot) => { const filling = channel.slots[slot]; return !filling || ("bots" in filling && filling.bots.length < 2) ? null : members(filling); },
    now: botNow,
  };
  const cancel = async (ids: readonly string[]): Promise<void> => {
    await Promise.all(ids.map((id) => runs.cancelRun(id, LEFT_BEHIND).catch((error: unknown) => { console.error(`event channels: could not cancel run ${id} (${nameOf(error)})`); })));
  };
  const tied = (batch: string, run: string): boolean => { try { channels.queued(batch, run); return true; } catch { return false; } };

  /** False when the queue did not take it. */
  function launch(batch: ReadyBatch): boolean {
    if (check(batch.channel)) return true;
    const channel = channels.get(batch.channel);
    if (channel?.state !== "on") return true;
    let run: string;
    try {
      const botId = batch.bot ?? botOf(channel, batch.slot);
      if (botId === null) throw new Error(`nobody fills the slot ${batch.slot}`);
      run = runs.enqueueWebhook({
        webhookId: channel.id, webhookName: channel.flow.name, botId, runOn: "computer", receivedAt: Date.now(), createdBy: channel.author,
        deliveryId: `${batch.id}.${batch.round}`, batchRef: batch.id, ...(batch.subject === null ? {} : { subjectRef: batch.subject }),
      }).id;
    } catch (error) {
      console.error(`event channels: a notice of ${batch.channel} waits, the queue did not take it (${nameOf(error)})`);
      return false;
    }
    if (!tied(batch.id, run)) {
      // It left, or was dropped, while the queue was refusing it. A run that already began has its batch.
      if (runs.runById(run)?.status === "queued") void cancel([run]);
    } else if (ended(run)) channels.finished(run);
    return true;
  }

  function schedule(): void {
    clearTimeout(timer);
    if (!started || stopped) return;
    const at = Math.min(channels.nextDue() ?? Infinity, refused?.at ?? Infinity, sweepAt);
    timer = setTimeout(pass, Math.max(0, at - Date.now()));
    timer.unref?.();
  }

  const meet = (id: string): void => { for (const one of channels.joined(id, groups)) tell({ ...one, type: "joined" }); };

  function pass(): void {
    try {
      const now = Date.now();
      if (now >= sweepAt) { sweepAt = now + SWEEP_MS; channels.sweep(); threads.settle(); for (const { id, state } of channels.list()) if (state === "on") meet(id); }
      const again = refused && now >= refused.at ? refused.batches : [];
      if (again.length) refused = null;
      const { ready, held, waiting: unassigned, crowded, joined } = channels.due(groups);
      const waiting = [...again, ...ready].filter((batch) => !launch(batch));
      if (waiting.length) refused = { batches: [...refused?.batches ?? [], ...waiting], at: now + RETRY_MS };
      const news = new Map<string, Extract<ChannelNews, { type: "held" }>>();
      for (const { channel, why } of held) {
        const key = `${channel} ${why}`, one = news.get(key) ?? { channel, type: "held", why, count: 0 };
        one.count++;
        news.set(key, one);
      }
      for (const one of news.values()) tell(one);
      for (const one of unassigned) tell({ ...one, type: "waiting" });
      for (const one of crowded) tell({ ...one, type: "crowded" });
      for (const one of joined) tell({ ...one, type: "joined" });
      schedule();
    } catch (error) {
      console.error(`event channels: could not look at what is due (${nameOf(error)})`);
      clearTimeout(timer);
      if (!stopped) { timer = setTimeout(pass, RETRY_MS); timer.unref?.(); }
    }
  }

  /** After an event was applied, or a channel paused or deleted: stops the runs left behind and looks at what is due.
   * Resolves once those runs have stopped. */
  function applied({ cancelled }: Pick<Applied, "cancelled">): Promise<void> {
    const stopping = cancel(cancelled);
    threads.settle();
    schedule();
    return stopping;
  }

  /** What a pause kept back, when the channel is on again. The one place that decides who is woken for it. */
  function turnedOn(id: string): void {
    const channel = channels.get(id);
    if (!channel) return;
    meet(id);
    const missed = channels.wakeMissed(id, (slot) => botOf(channel, slot), groups);
    if (missed.woken || missed.left) tell({ channel: id, type: "missed", ...missed });
    schedule();
  }

  function hearAsk({ id, webhookId, botId, threadId, asked, status }: Pick<RoutineRun, "id" | "webhookId" | "botId" | "threadId" | "asked" | "status">): void {
    if (!asked || ENDED.has(status) || webhookId === undefined || !threadId) {
      clearTimeout(asking.get(id));
      asking.delete(id);
    } else if (!asking.has(id) && !stopped) {
      const clock = setTimeout(() => {
        const now = runs.runById(id)?.asked;
        if (now) tell({ channel: webhookId, type: "stalled", bot: botId, thread: threadId, ...(now.tool === undefined ? {} : { tool: now.tool }) });
      }, Math.max(0, asked.since + STALLED_MS - Date.now()));
      clock.unref?.();
      asking.set(id, clock);
    }
  }

  function item({ id, flow, slots, author, state, pausedReason }: Channel): AutomationItem {
    const botGroups = Object.values(slots).map((filling) => ("bots" in filling ? filling.bots : members(filling))), botIds = [...new Set(botGroups.flat())];
    return { id, name: flow.name, botId: botIds[0] ?? "", botIds, botGroups, createdBy: author, enabled: state === "on", pausedReason: state === "paused" ? savedPause(pausedReason) : undefined };
  }

  /** For host/automation-authority.ts. One that only watches wakes nobody, so nobody's authority pauses it. */
  const source: AutomationSource = {
    kind: "channel",
    list: () => (stopped ? [] : channels.list()).map(item),
    pause: (id, reason) => { void applied(channels.setState(id, "paused", reason)); },
    // It may have been changed, or lost what it needs, while it was paused.
    resume(id) {
      const channel = channels.get(id);
      if (channel && ready(channel, channel.author, "on").length) {
        void applied(channels.setState(id, "paused", NOT_READY));
        tell({ channel: id, type: "not-ready" });
        return false;
      }
      channels.setState(id, "on");
      turnedOn(id);
    },
    // What is off holds no batch: `setState` dropped them.
    cancelQueued: () => {},
  };

  return {
    source, item, applied, turnedOn,
    /** Once the routine queue is there: settles what a stop left behind, and starts the clock. */
    start(): void {
      channels.recover((run) => (runs.runById(run) === undefined ? "gone" : ended(run) ? "ended" : "live"));
      started = true;
      pass();
    },
    /** The conversation a run of a channel works in; null for any other run, and when it cannot be opened. */
    threadOf(run: Pick<RoutineRun, "id" | "botId" | "webhookId" | "batchRef" | "subjectRef">): string | null {
      if (run.batchRef === undefined || run.webhookId === undefined) return null;
      try { return threads.open({ id: run.batchRef, channel: run.webhookId, subject: run.subjectRef ?? null }, run.botId); }
      catch (error) { console.error(`event channels: no conversation for run ${run.id} (${nameOf(error)})`); return null; }
    },
    /** The text of a run, built as its turn starts and the same at a second start; null when there is nothing to tell. */
    prompt(run: Pick<RoutineRun, "id" | "webhookId" | "threadId" | "batchRef" | "retried">): string | null {
      const channel = run.webhookId === undefined ? null : channels.get(run.webhookId);
      if (!channel || run.batchRef === undefined || !run.threadId) return null;
      // Saved in the queue right before a stop, so its batch was not told which run it has.
      const told = channels.start(run.id) ?? (tied(run.batchRef, run.id) ? channels.start(run.id) : null);
      const instructions = told && channel.flow.nodes.find(({ id }) => id === told.batch.node)?.instructions as string | undefined;
      if (!told || !instructions || (!told.events.length && !told.missed)) return null;
      const signals = botSignals(channel.flow);
      return channelNotice({ name: channel.flow.name, instructions, signals, heard: heardNotice(conversation(run.threadId), instructions, run.retried !== undefined, signals), ...told });
    },
    /** Every change of a run: at its end for good, nothing an event brought stays in the channels' file. */
    runChanged(run: Pick<RoutineRun, "id" | "webhookId" | "botId" | "batchRef" | "status" | "threadId" | "asked">): void {
      // Past the stop the file is closed: the next start settles what is left.
      if (run.batchRef === undefined || stopped) return;
      hearAsk(run);
      if (!ENDED.has(run.status)) return;
      const first = channels.finished(run.id);
      if (first && run.webhookId !== undefined && (run.status === "failed" || run.status === "missed")) tell({ channel: run.webhookId, type: "failed", bot: run.botId });
      if (channels.freed(Date.now() + SETTLING_MS)) schedule();
      if (run.threadId) threads.turnEnded(run.threadId);
    },
    stop(): void { stopped = true; clearTimeout(timer); for (const clock of asking.values()) clearTimeout(clock); asking.clear(); },
  };
}

export type EventChannelWake = ReturnType<typeof createEventChannelWake>;
