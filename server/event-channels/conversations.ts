import type { DatabaseSync } from "node:sqlite";

export interface SubjectConversation { thread: string; bot: string }
export interface LiveConversation extends SubjectConversation { channel: string; subject: string }

/** The conversations channels opened, by thread. One stays here after its subject, and its channel, are gone, until the
 * conversation itself is deleted: its asks are still its author's. `ended` is written with what ended it; `settled` once
 * the conversation was closed too, so a stop between the two leaves it to close at the next start. */
export function conversationRows(db: DatabaseSync, now: () => number) {
  const rows = {
    current: db.prepare("SELECT thread, bot FROM conversations WHERE channel = ? AND subject = ? AND ended IS NULL"),
    apart: db.prepare("SELECT apart FROM subjects WHERE channel = ? AND ref = ?"),
    add: db.prepare("INSERT INTO conversations (thread, bot, channel, subject, author) SELECT ?, ?, id, ?, author FROM channels WHERE id = ? ON CONFLICT (thread) DO NOTHING"),
    of: db.prepare("SELECT thread, bot FROM conversations WHERE channel = ? ORDER BY rowid"),
    live: db.prepare("SELECT thread, bot, channel, subject FROM conversations WHERE ended IS NULL AND subject IS NOT NULL ORDER BY rowid"),
    about: db.prepare("SELECT channel, subject FROM conversations WHERE thread = ? AND ended IS NULL"),
    channelOf: db.prepare("SELECT channel FROM conversations WHERE thread = ?"),
    single: db.prepare("SELECT 1 FROM conversations WHERE thread = ? AND subject IS NULL"),
    author: db.prepare("SELECT coalesce(channels.author, conversations.author) AS author FROM conversations LEFT JOIN channels ON channels.id = conversations.channel WHERE thread = ?"),
    end: db.prepare("UPDATE conversations SET ended = ? WHERE thread = ? AND ended IS NULL"),
    endSubject: db.prepare("UPDATE conversations SET ended = ?, ended_by = ? WHERE channel = ? AND subject = ? AND ended IS NULL"),
    endChannel: db.prepare("UPDATE conversations SET ended = ? WHERE channel = ? AND ended IS NULL"),
    endAll: db.prepare("UPDATE conversations SET ended = ? WHERE ended IS NULL"),
    turn: db.prepare("UPDATE conversations SET slot = ? WHERE channel = ? AND subject = ? AND ended IS NULL"),
    slot: db.prepare("SELECT slot FROM conversations WHERE thread = ? AND ended IS NULL"),
    ended: db.prepare("SELECT thread, bot, ended_by AS event FROM conversations WHERE ended IS NOT NULL AND settled = 0 ORDER BY rowid"),
    settle: db.prepare("UPDATE conversations SET settled = 1 WHERE thread = ?"),
    forget: db.prepare("DELETE FROM conversations WHERE thread = ?"),
    forgetQuestions: db.prepare("DELETE FROM questions WHERE thread = ?"),
  };
  const plain = (found: unknown[]) => (found as SubjectConversation[]).map((row) => ({ ...row }));
  return {
    /** What the host uses. */
    door: {
      /** The open conversation of a subject. */
      current(channel: string, subject: string): SubjectConversation | null {
        const row = rows.current.get(channel, subject) as SubjectConversation | undefined;
        return row ? { ...row } : null;
      },
      /** Whether the flow gives each notice of this subject a conversation of its own. */
      apart: (channel: string, subject: string): boolean => (rows.apart.get(channel, subject) as { apart: number } | undefined)?.apart === 1,
      /** `subject` null: the conversation of one notice alone. */
      opened({ thread, bot, channel, subject }: SubjectConversation & { channel: string; subject: string | null }): void { rows.add.run(thread, bot, subject, channel); },
      of: (channel: string): SubjectConversation[] => plain(rows.of.all(channel)),
      /** What an open conversation is about; `subject` null: one notice alone. Null: ended, or no channel opened it. */
      about(thread: string): { channel: string; subject: string | null } | null {
        const row = rows.about.get(thread) as { channel: string; subject: string | null } | undefined;
        return row ? { ...row } : null;
      },
      /** The channel that opened it, also once it ended: what a conversation lists never changes. Null: none did. */
      channelOf: (thread: string): string | null => (rows.channelOf.get(thread) as { channel: string } | undefined)?.channel ?? null,
      /** The destination of its last turn; null once it ended, and in one of one notice alone. */
      slotOf: (thread: string): string | null => (rows.slot.get(thread) as { slot: string | null } | undefined)?.slot ?? null,
      /** Every open conversation of a subject, of all channels. */
      live: (): LiveConversation[] => (rows.live.all() as unknown as LiveConversation[]).map((row) => ({ ...row })),
      /** Whether this conversation is of one notice alone. */
      single: (thread: string): boolean => rows.single.get(thread) !== undefined,
      author: (thread: string): string | null => (rows.author.get(thread) as { author: string } | undefined)?.author ?? null,
      end(thread: string): void { rows.end.run(now(), thread); },
      /** Those that ended and are still to be closed. `event`: the type of the event that ended the subject, if one did. */
      ended: (): (SubjectConversation & { event?: string })[] =>
        (rows.ended.all() as unknown as (SubjectConversation & { event: string | null })[]).map(({ event, ...row }) => ({ ...row, ...(event === null ? {} : { event }) })),
      settled(thread: string): void { rows.settle.run(thread); },
      forget(thread: string): void { rows.forgetQuestions.run(thread); rows.forget.run(thread); },
    },
    /** A turn of the subject starts, for this destination. Its batch goes with the turn, and this stays with the conversation. */
    turn(channel: string, subject: string, slot: string): void { rows.turn.run(slot, channel, subject); },
    endSubject(channel: string, subject: string, event: string | null = null): void { rows.endSubject.run(now(), event, channel, subject); },
    endChannel(channel: string): void { rows.endChannel.run(now(), channel); },
    endAll(): void { rows.endAll.run(now()); },
  };
}

export type SubjectConversations = ReturnType<typeof conversationRows>["door"];
