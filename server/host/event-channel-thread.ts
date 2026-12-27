// The conversation an entry channel's subject has with its bot (ADR 0020): one for each channel, bot and subject, used
// again at every notice. The channels' file says which it is and when it ended, in the same write as the event that ended
// it; the conversation is closed after, by `settle`, which a stop in between only delays.
import type { ReadyBatch } from "../event-channels/batches.ts";
import type { EventChannels } from "../event-channels/store.ts";
import type { Store } from "../store.ts";

export interface EventChannelThreadsDeps {
  channels: Pick<EventChannels, "get" | "conversations" | "questions">;
  store: Pick<Store, "bot" | "tasks" | "taskByThread" | "createTask" | "setTaskClosedBy">;
  now?(): number;
}

const two = (value: number) => String(value).padStart(2, "0");
const hour = (at: Date) => `${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())} ${two(at.getHours())}:${two(at.getMinutes())}`;
/** A title is cut at 80 characters (task-record.ts), and what follows the name tells one conversation from another. */
const NAME_MAX = 54;

export function createEventChannelThreads({ channels, store, now = Date.now }: EventChannelThreadsDeps) {
  const { conversations } = channels;
  const listeners: ((thread: string) => void)[] = [];

  /** Closes the conversations that ended. For after events, a sweep or a delete, and at the start. */
  function settle(): void {
    for (const { thread, bot } of conversations.ended()) {
      const owner = store.bot(bot), task = store.taskByThread(bot, thread);
      if (owner && task && !task.closedBy) store.setTaskClosedBy(bot, thread, { botId: owner.id, name: owner.name, at: now() });
      conversations.settled(thread);
      for (const tell of listeners) tell(thread);
    }
  }

  function create(batch: Pick<ReadyBatch, "id" | "channel">, botId: string): string {
    const bot = store.bot(botId), channel = channels.get(batch.channel);
    if (!bot || !channel) throw new Error("The channel or the bot of this notice is gone.");
    const creationKey = `event-channel:${batch.id}`;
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

  return {
    /** Where this notice's turn runs: the subject's open conversation with this bot, or a new one. The same notice asked
     * again gets the same answer. */
    open(batch: Pick<ReadyBatch, "id" | "channel" | "subject">, botId: string): string {
      const subject = batch.subject !== null && !conversations.apart(batch.channel, batch.subject) ? batch.subject : null;
      const current = subject === null ? null : conversations.current(batch.channel, subject);
      if (current) {
        const task = store.taskByThread(current.bot, current.thread);
        if (current.bot === botId && task && !task.closedBy) return current.thread;
        conversations.end(current.thread);
      }
      const thread = create(batch, botId);
      conversations.opened({ thread, bot: botId, channel: batch.channel, subject });
      settle();
      return thread;
    },
    /** A conversation of one notice alone ends with its turn, or with the last question that turn left; a subject's goes on. */
    turnEnded(threadId: string): void {
      if (!conversations.single(threadId) || channels.questions.of(threadId).length) return;
      conversations.end(threadId);
      settle();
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
