// The conversation an entry channel's subject has with its bot (ADR 0020): one for each channel, bot and subject, used
// again at every notice. The channels' file says which it is and when it ended, in the same write as the event that ended
// it; the conversation is closed after, by `settle`, which a stop in between only delays. Each is a session of a line of
// work (ADR 0034). While those cannot be read, none is opened nor closed.
import type { ReadyBatch } from "../event-channels/batches.ts";
import type { EventChannels } from "../event-channels/store.ts";
import type { Store } from "../store.ts";
import { shortId } from "../work-lines/board.ts";
import { besideNote } from "../work-lines/busy-line.ts";
import { lineIntro } from "../work-lines/line-intro.ts";
import type { NamedKey, Outcome } from "../work-lines/lines.ts";
import type { WorkLinesHost } from "./work-lines-host.ts";

export interface EventChannelThreadsDeps {
  channels: Pick<EventChannels, "get" | "conversations" | "questions" | "lineKey">;
  lines: Pick<WorkLinesHost, "registry" | "refusal">;
  store: Pick<Store, "bot" | "tasks" | "taskByThread" | "createTask" | "setTaskClosedBy">;
  /** Someone took this conversation over: its work ending does not end it, since they still answer in it. */
  kept?(threadId: string): boolean;
  /** Whether the mandate of this channel lets the bot guide another session of its line. */
  guides?(channel: string, botId: string): boolean;
  now?(): number;
}

const two = (value: number) => String(value).padStart(2, "0");
const hour = (at: Date) => `${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())} ${two(at.getHours())}:${two(at.getMinutes())}`;
const keyOf = (batch: string) => `event-channel:${batch}`;
/** A title is cut at 80 characters (task-record.ts), and what follows the name tells one conversation from another. */
const NAME_MAX = 54;

export function createEventChannelThreads({ channels, store, lines, kept = () => false, guides = () => false, now = Date.now }: EventChannelThreadsDeps) {
  const { conversations } = channels;
  const listeners: ((thread: string) => void)[] = [];

  /** Closes the conversations that ended. For after events, a sweep or a delete, and at the start. */
  function settle(): void {
    const registry = lines.registry();
    if (!registry) return;
    for (const { thread, bot } of conversations.ended()) {
      const owner = store.bot(bot), task = store.taskByThread(bot, thread);
      if (owner && task && !task.closedBy) store.setTaskClosedBy(bot, thread, { botId: owner.id, name: owner.name, at: now() });
      registry.endSession(thread, "done");
      conversations.settled(thread);
      for (const tell of listeners) tell(thread);
    }
  }

  function create(batch: Pick<ReadyBatch, "id" | "channel">, botId: string): string {
    const bot = store.bot(botId), channel = channels.get(batch.channel);
    if (!bot || !channel) throw new Error("The channel or the bot of this notice is gone.");
    const creationKey = keyOf(batch.id);
    // Opened for this same notice before a stop. One that ended is not used again: its notice waited for a new run.
    const opened = store.tasks(botId).find((task) => task.creationKey === creationKey && !task.closedBy);
    if (opened) return opened.threadId;
    // Privacy: the title is kept outside the conversation's own file, so nothing an event brought may be in it.
    const base = `${channel.flow.name.slice(0, NAME_MAX).trim()} · ${hour(new Date(now()))}`;
    // Subjects that open in the same minute are numbered, so no two of the bot's conversations read alike.
    const taken = new Set(store.tasks(botId).map((task) => task.title));
    let title = base;
    for (let number = 2; taken.has(title); number += 1) title = `${base} · ${number}`;
    const task = store.createTask(botId, title, false, undefined, { kind: "channel", botId: bot.id, name: bot.name, at: now() }, undefined, undefined, undefined, undefined, creationKey);
    if (!task) throw new Error("The conversation of this notice could not be opened.");
    return task.threadId;
  }

  /** The subject's own conversation, where it goes on with this bot. */
  function own({ channel, subject }: Pick<ReadyBatch, "channel" | "subject">, botId: string): string | null {
    const current = subject === null || conversations.apart(channel, subject) ? null : conversations.current(channel, subject);
    return current?.bot === botId && isOpen(botId, current.thread) ? current.thread : null;
  }
  const isOpen = (botId: string, thread: string): boolean => { const task = store.taskByThread(botId, thread); return task !== undefined && !task.closedBy; };
  /** The open sessions of this conversation's line: the subject's own, and the one beside it. */
  function openOf(thread: string): { main?: string; beside?: string } {
    const registry = lines.registry(), line = registry?.lineOfThread(thread);
    if (!registry || !line) return {};
    const open = registry.sessionsOf(line.id).flatMap(({ thread: one, endedAt }) => { const about = endedAt === null ? conversations.about(one) : null; return about ? [{ one, about }] : []; });
    const main = open.find(({ about }) => about.subject !== null)?.one;
    // Where each notice has a conversation of its own, none is beside another.
    return main === undefined ? {} : { main, beside: open.find(({ about }) => about.subject === null)?.one };
  }

  return {
    /** Where a notice's turn runs while the subject's own conversation works (work-lines/busy-line.ts): a session of the
     * same line that ends with its turn, one at most, which later notices join. Null when there is no such conversation
     * to be beside. Whoever asks knows that it works. */
    beside(batch: Pick<ReadyBatch, "id" | "channel" | "subject">, botId: string): string | null {
      const main = own(batch, botId), registry = lines.registry();
      if (main === null) return null;
      if (!registry) throw lines.refusal();
      const line = registry.lineOfThread(main), { beside } = openOf(main);
      if (!line) return null;
      if (beside !== undefined && isOpen(botId, beside)) return beside;
      const thread = create(batch, botId);
      registry.openSession(line.id, thread);
      // Kept as the conversation of one notice alone, which ends with its turn and is never the subject's.
      conversations.opened({ thread, bot: botId, channel: batch.channel, subject: null });
      return thread;
    },
    /** Every open one, by its subject. */
    besides: (): { thread: string; bot: string; channel: string; subject: string }[] =>
      conversations.live().flatMap(({ thread, ...of }) => { const { beside } = openOf(thread); return beside === undefined ? [] : [{ ...of, thread: beside }]; }),
    /** Whether this conversation only answers beside one that works: its turns take none of the bot's places. */
    answers: (thread: string): boolean => openOf(thread).beside === thread,
    /** Where this notice's turn runs: the subject's open conversation with this bot, or a new one. The same notice asked
     * again gets the same answer. */
    open(batch: Pick<ReadyBatch, "id" | "channel" | "subject">, botId: string): string {
      const subject = batch.subject !== null && !conversations.apart(batch.channel, batch.subject) ? batch.subject : null;
      const current = subject === null ? null : conversations.current(batch.channel, subject);
      // Its first try began beside the subject's own conversation, and a second one goes on there.
      const beside = current ? openOf(current.thread).beside : undefined;
      if (beside !== undefined && store.tasks(botId).some((task) => task.threadId === beside && !task.closedBy && task.creationKey === keyOf(batch.id))) return beside;
      if (current) {
        const task = store.taskByThread(current.bot, current.thread);
        if (current.bot === botId && task && !task.closedBy) return current.thread;
      }
      const registry = lines.registry();
      if (!registry) throw lines.refusal();
      const thread = create(batch, botId), passed = current && current.bot !== botId ? current.thread : undefined;
      const line = registry.startSession({ bot: botId, ...channels.lineKey(batch.channel, batch.subject) }, thread, passed);
      if (passed) registry.endSession(passed, "handed-over", line.id);
      if (current) conversations.end(current.thread);
      conversations.opened({ thread, bot: botId, channel: batch.channel, subject });
      settle();
      return thread;
    },
    /** A conversation of one notice alone ends with its turn, or with the last question that turn left; a subject's goes on. */
    turnEnded(threadId: string, outcome: Exclude<Outcome, "handed-over"> = "done"): void {
      if (!conversations.single(threadId) || channels.questions.of(threadId).length || kept(threadId)) return;
      lines.registry()?.endSession(threadId, outcome);
      conversations.end(threadId);
      settle();
    },
    /** Nothing is owed in this session of work any more (demands-host.ts): it ends, and the next notice of its subject opens
     * another. A question still open keeps it. */
    workDone(threadId: string, outcome: "done" | "cancelled"): void {
      if (channels.questions.of(threadId).length || kept(threadId)) return;
      lines.registry()?.endSession(threadId, outcome);
      conversations.end(threadId);
      settle();
    },
    /** No session of work goes on in it any more. */
    over: (threadId: string): boolean => conversations.about(threadId) === null,
    /** Someone cancelled it: it ends now, with what it still asks. */
    cancel(threadId: string): void {
      lines.registry()?.endSession(threadId, "cancelled");
      conversations.end(threadId);
      settle();
    },
    /** What a notice of this subject would wake the bot in, with nothing opened: its open conversation, or the key of the
     * line the new one would be of. */
    whereTo({ channel, subject }: Pick<ReadyBatch, "channel" | "subject">, botId: string): { thread: string } | { key: NamedKey } | null {
      if (!channels.get(channel)) return null;
      const thread = own({ channel, subject }, botId);
      return thread !== null ? { thread } : { key: { bot: botId, ...channels.lineKey(channel, subject) } };
    },
    /** What its first notice tells of the sessions before it, and of the one it is beside. */
    intro(threadId: string): string {
      const registry = lines.registry();
      if (!registry) return "";
      const { main, beside } = openOf(threadId);
      if (main === undefined || beside !== threadId) return lineIntro(registry, threadId);
      const channel = conversations.about(threadId)?.channel, line = registry.lineOfThread(threadId);
      const told = channel !== undefined && line && guides(channel, line.bot) ? shortId(line.id) : undefined;
      return [besideNote(registry.stateOf(main), told), lineIntro(registry, threadId)].filter(Boolean).join("\n\n");
    },
    settle,
    /** Told of each conversation once it ended and was closed. */
    whenEnded(listener: (thread: string) => void): void { listeners.push(listener); },
    /** The person key of whom this conversation's asks are for; null when no channel opened it. */
    authorOf: (threadId: string): string | null => conversations.author(threadId),
    deleted: (threadId: string): void => conversations.forget(threadId),
  };
}

export type EventChannelThreads = ReturnType<typeof createEventChannelThreads>;
