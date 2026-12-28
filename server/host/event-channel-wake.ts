// The clock of the entry channels: when a batch's wait is over it becomes one run in the routine queue, which keeps a
// subject's turns apart and in order. The channels' file holds the batch until that run ends for good.
import type { SlotFilling } from "../../shared/event-channel-edits.ts";
import type { ChannelLack, ChannelPause } from "../../shared/event-channel-view.ts";
import type { AutomationPause } from "../../shared/routines.ts";
import type { ReadyBatch, RunFinish } from "../event-channels/batches.ts";
import type { PollFailure } from "../event-channels/poll-failed.ts";
import { type BotSignal, type Emitted, handled } from "../event-channels/signal-contract.ts";
import { botSignals } from "../event-channels/signals.ts";
import type { FullWhy } from "../event-channels/receipts.ts";
import type { Applied, Channel, ChannelGroups, EventChannels, RunEnd } from "../event-channels/store.ts";
import type { EventRunInput } from "../routine-events.ts";
import type { RoutineRun } from "../routines.ts";
import { type AutomationItem, type AutomationSource, savedPause } from "./automation-authority.ts";
import { channelNotice, heardNotice, type HeardMessage } from "./event-channel-prompt.ts";
import { createBeside } from "./event-channel-beside.ts";
import type { EventChannelThreads } from "./event-channel-thread.ts";
import { createUnanswered, type QuestionHost, withdrawsQuestions } from "./event-channel-unanswered.ts";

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
  threads: Pick<EventChannelThreads, "open" | "beside" | "besides" | "whereTo" | "turnEnded" | "workDone" | "settle" | "whenEnded" | "intro">;
  runs: { enqueueWebhook(input: EventRunInput): { id: string }; cancelRun(id: string, reason: string): Promise<unknown>; runById(id: string): EndingRun | undefined; runForThread(threadId: string): Pick<RoutineRun, "status"> | null };
  /** `features.singleLine` (event-channel-beside.ts). */
  singleLine(): boolean;
  /** A turn, of a run or not, is going on in this conversation. */
  works(botId: string, threadId: string): boolean;
  /** Why this channel's author may not run it, asked right before; it is paused by then. */
  check(channel: string): AutomationPause | undefined;
  conversation(threadId: string): { messages: readonly HeardMessage[]; said(prompt: string): boolean };
  /** Who is in a slot, as it is now. */
  members(filling: SlotFilling): readonly string[];
  /** What keeps the channel from being turned on in this person's name. */
  ready(channel: Channel, author: string, to: "on" | "watching"): ChannelLack[];
  /** What a channel of a group lacks of it, asked right before it wakes anybody. */
  ownerLacks(channel: Channel, author: string): ChannelLack[];
  /** Whether a bot could take a subject of this slot now. */
  botNow: ChannelGroups["now"];
  /** The person paused this bot: what it is to hear waits until it is resumed. */
  botPaused?(botId: string): boolean;
  tell(news: ChannelNews): void;
  /** For the questions nobody answers. */
  questions: QuestionHost;
}

type EndingRun = Pick<RoutineRun, "id" | "webhookId" | "botId" | "status" | "threadId" | "asked" | "endedBy" | "retried" | "subjectRef" | "beside">;
/** Its failure is an event of the subject: the last try failed, or the server let it go before its turn. A turn someone
 * stopped, and a notice a later event took the place of, are none. */
const finishOf = ({ status, endedBy }: Pick<RoutineRun, "status" | "endedBy">): RunFinish =>
  status === "completed" ? "ended" : endedBy === "interrupted" || (status === "cancelled" && endedBy !== "server") ? "interrupted" : "failed";
/** What came of a conversation of one notice alone. */
const OUTCOMES = { ended: "done", interrupted: "cancelled", failed: "failed" } as const;

export function createEventChannelWake({ channels, threads, runs, check, conversation, members, ready, ownerLacks, botNow, botPaused, tell, works, singleLine, questions }: EventChannelWakeDeps) {
  /** A run has this conversation, begun or to be tried again. */
  const taken = (thread: string): boolean => { const run = runs.runForThread(thread); return run !== null && !ENDED.has(run.status); };
  const beside = createBeside({ singleLine, channels, threads, works, taken, botOf: (run) => runs.runById(run)?.botId });
  let timer: ReturnType<typeof setTimeout> | undefined, started = false, stopped = false, sweepAt = 0;
  let refused: { batches: ReadyBatch[]; at: number } | null = null;
  /** Runs that wait on a person, each with its clock. One stays here after it was told, until the wait ends. */
  const asking = new Map<string, ReturnType<typeof setTimeout>>();
  /** Runs that ended before the clock started, some while the queue was still being read. */
  const early: EndingRun[] = [];
  const asks = questions && createUnanswered({
    ...questions, channels, runs, changed: () => { schedule(); }, free: (thread) => { threads.turnEnded(thread); },
    expired({ channel, bot, thread }, emitted) {
      void applied(emitted);
      if (!handled(emitted.effect)) tell({ channel, type: "unanswered", bot, thread });
    },
  });
  if (asks) threads.whenEnded(asks.conversationEnded);

  const ended = (run: string) => { const found = runs.runById(run); return found !== undefined && ENDED.has(found.status); };
  const botOf = (channel: Channel, slot: string): string | null => { const filling = channel.slots[slot]; return filling && "bots" in filling && filling.bots.length === 1 ? filling.bots[0]! : null; };
  /** One bot alone in a list is no group: its notices wait in the queue, as they always did. */
  const groups: ChannelGroups = {
    members: (channel, slot) => { const filling = channel.slots[slot]; return !filling || ("bots" in filling && filling.bots.length < 2) ? null : members(filling); },
    now: botNow,
    paused: (channel, slot) => { const bot = botOf(channel, slot); return bot !== null && botPaused?.(bot) === true; },
  };
  const cancel = async (ids: readonly string[]): Promise<void> => {
    await Promise.all(ids.map((id) => runs.cancelRun(id, LEFT_BEHIND).catch((error: unknown) => { console.error(`event channels: could not cancel run ${id} (${nameOf(error)})`); })));
  };
  const tied = (batch: string, run: string): boolean => { try { channels.queued(batch, run); return true; } catch { return false; } };

  /** Pauses a channel whose group is gone or no longer has its author: nothing goes to anybody else. */
  function orphaned(channel: Channel): boolean {
    if (!ownerLacks(channel, channel.author).length) return false;
    void applied(channels.setState(channel.id, "paused", NOT_READY));
    tell({ channel: channel.id, type: "not-ready" });
    return true;
  }

  /** The bot was deleted: it leaves the destinations. A running channel left with one nobody fills stops. */
  function botGone(botId: string): void {
    for (const { id, emptied } of channels.forgetBot(botId)) {
      const channel = channels.get(id)!;
      if ((channel.state !== "on" && channel.state !== "watching") || !ready(channel, channel.author, channel.state).some(({ code, slot }) => code === "slot-empty" && emptied.includes(slot!))) continue;
      void applied(channels.setState(id, "paused", NOT_READY));
      tell({ channel: id, type: "not-ready" });
    }
    schedule();
  }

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
    } else if (ended(run)) over(runs.runById(run)!);
    return true;
  }

  /** What came of a run that did not end well. Its author hears unless a rule dealt with it. */
  function failure({ channel, emitted }: RunEnd, bot: string): void {
    if (emitted) void applied(emitted);
    if (!emitted || !handled(emitted.effect)) tell({ channel, type: "failed", bot });
  }

  /** At the end of a run for good, nothing an event brought stays in the channels' file. */
  /** Let go because the person paused its bot, while it was queued: the notice waits for the resume. */
  const waitsAgain = (run: EndingRun): boolean => run.status === "cancelled" && run.endedBy === "server" && botPaused?.(run.botId) === true && channels.waitAgain(run.id);

  function over(run: EndingRun): void {
    if (waitsAgain(run)) { leave(run); return schedule(); }
    const how = finishOf(run), end = channels.finished(run.id, how);
    if (end && (how === "failed" || run.status === "failed")) failure(end, run.botId);
    leave(run);
    if (channels.freed(Date.now() + SETTLING_MS)) schedule();
  }

  function leave(run: EndingRun): void {
    asks?.pass();
    const { threadId } = run;
    // A question its last words ask gets its card right after this, and keeps the conversation of one notice open.
    queueMicrotask(() => {
      if (stopped) return;
      if (threadId) { asks?.turnOver(threadId); beside.ended(threadId, run, OUTCOMES[finishOf(run)]); }
      beside.settle();
    });
  }

  function schedule(): void {
    clearTimeout(timer);
    if (!started || stopped) return;
    const at = Math.min(channels.nextDue() ?? Infinity, refused?.at ?? Infinity, asks?.nextAt() ?? Infinity, sweepAt);
    timer = setTimeout(pass, Math.max(0, at - Date.now()));
    timer.unref?.();
  }

  const meet = (id: string): void => { for (const one of channels.joined(id, groups)) tell({ ...one, type: "joined" }); };

  function pass(): void {
    try {
      const now = Date.now();
      if (now >= sweepAt) { sweepAt = now + SWEEP_MS; channels.sweep(); threads.settle(); beside.settle(); for (const { id, state } of channels.list()) if (state === "on") meet(id); }
      asks?.pass();
      // Before anything is given out: a channel whose group is gone, or no longer has its author, gives nothing.
      for (const channel of channels.list()) if (channel.state === "on" || channel.state === "watching") orphaned(channel);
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
    // Before the start, what a stop left behind is not settled yet.
    if (started) asks?.pass();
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
    asks?.pass();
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

  function item({ id, flow, slots, author, state, pausedReason, revision, unconfirmed }: Channel): AutomationItem {
    const botGroups = Object.values(slots).map((filling) => ("bots" in filling ? filling.bots : members(filling))), botIds = [...new Set(botGroups.flat())];
    return { id, name: flow.name, botId: botIds[0] ?? "", botIds, botGroups, createdBy: author, enabled: state === "on", pausedReason: state === "paused" ? savedPause(pausedReason) : undefined, updatedAt: revision, ...(unconfirmed ? { unconfirmed } : {}) };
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
    source, item, applied, turnedOn, botGone,
    /** Once the routine queue is there: settles what a stop left behind, and starts the clock. */
    start(): void {
      const failed = channels.recover((id) => { const run = runs.runById(id); return !run ? "gone" : ENDED.has(run.status) ? finishOf(run) : "live"; });
      started = true;
      asks?.start();
      for (const end of failed) { const bot = runs.runById(end.run)?.botId; if (bot) failure(end, bot); }
      for (const run of early.splice(0)) leave(run);
      beside.start();
      pass();
    },
    subjectWork: beside.subjectWork,
    /** Nothing is owed in this session of work any more. A notice that found no place keeps it: its turn is to be there,
     * and what it leaves done ends the session. */
    workDone(threadId: string, outcome: "done" | "cancelled"): void { if (!taken(threadId)) threads.workDone(threadId, outcome); },
    /** The conversation a run of a channel works in; null for any other run, and when it cannot be opened. `aside`: the
     * session beside its subject's own, which works. */
    threadOf(run: Pick<RoutineRun, "id" | "botId" | "webhookId" | "batchRef" | "subjectRef">, aside = false): string | null {
      if (run.batchRef === undefined || run.webhookId === undefined) return null;
      const batch = { id: run.batchRef, channel: run.webhookId, subject: run.subjectRef ?? null };
      try { return (aside ? threads.beside(batch, run.botId) : null) ?? threads.open(batch, run.botId); }
      catch (error) { console.error(`event channels: no conversation for run ${run.id} (${nameOf(error)})`); return null; }
    },
    /** The text of a run, built as its turn starts and the same at a second start; null when there is nothing to tell. */
    prompt(run: Pick<RoutineRun, "id" | "botId" | "webhookId" | "threadId" | "batchRef" | "retried">): string | null {
      const channel = run.webhookId === undefined ? null : channels.get(run.webhookId);
      if (!channel || run.batchRef === undefined || !run.threadId) return null;
      // Saved in the queue right before a stop, so its batch was not told which run it has.
      const told = channels.start(run.id) ?? (tied(run.batchRef, run.id) ? channels.start(run.id) : null);
      beside.settle();
      const instructions = told && channel.flow.nodes.find(({ id }) => id === told.batch.node)?.instructions as string | undefined;
      if (!told || !instructions || (!told.events.length && !told.missed)) return null;
      const signals = botSignals(channel.flow), { subject, slot } = told.batch;
      if (subject !== null) asks?.turnStarted(run.threadId, { run: run.id, bot: run.botId, channel: channel.id, subject, slot });
      return channelNotice({ name: channel.flow.name, instructions, signals, heard: heardNotice(conversation(run.threadId), instructions, run.retried !== undefined, signals), intro: threads.intro(run.threadId), ...told });
    },
    /** An event a bot returns, and all that follows from it. */
    emit(signal: BotSignal): Emitted {
      const emitted = channels.emit(signal), { effect } = emitted, { channel, subject } = signal;
      if (effect.is === "woke" || effect.is === "held") asks?.subjectLeft(channel, subject, effect.slot);
      else if (effect.is === "state" && effect.set === "closed") asks?.subjectLeft(channel, subject, null);
      void applied(emitted);
      if (effect.is === "held") tell({ channel, type: "held", why: effect.why, count: 1 });
      return emitted;
    },
    /** Whether this channel withdraws what nobody answers: then a question in words gets a card (ask-cards.ts). */
    withdraws: (channel: string): boolean => !stopped && withdrawsQuestions(channels, channel),
    /** Every change of a run. */
    runChanged(run: EndingRun & Pick<RoutineRun, "batchRef">): void {
      // Past the stop the file is closed: the next start settles what is left.
      if (run.batchRef === undefined || stopped) return;
      hearAsk(run);
      if (run.status === "queued") asks?.triesAgain(run);
      if (!ENDED.has(run.status)) return;
      // Before the start a pause counts too: `recover` would take what it let go for a run that is over.
      if (started) over(run); else { waitsAgain(run); early.push(run); }
    },
    stop(): void { stopped = true; asks?.stop(); clearTimeout(timer); for (const clock of asking.values()) clearTimeout(clock); asking.clear(); },
  };
}

export type EventChannelWake = ReturnType<typeof createEventChannelWake>;
