// Which conversation a message came by, and which line of the web one is: asked of messengers.db by references that only
// its key makes, so nobody names a conversation by guessing.
import type { MessengerDb } from "./db.ts";
import type { Undelivered } from "./outbox.ts";

/** Where what was handed to the way out stands. */
export type LeftAs = { is: "going" | "sent" } | { is: "failed"; why: Undelivered };

const DAY = 86_400_000;

export function createTrace({ db }: Pick<MessengerDb, "db">) {
  return {
    conversationOf: (key: string): string | null => (db.prepare("SELECT conversation FROM inbox WHERE ref = ?").get(key)?.conversation as string | undefined) ?? null,
    receivedAt: (key: string): number | null => (db.prepare("SELECT received_at AS at FROM inbox WHERE ref = ?").get(key)?.at as number | undefined) ?? null,
    placeOf(conversation: string): { channel: string; contact: string } | null {
      const row = db.prepare("SELECT channel, contact FROM conversations WHERE id = ? AND kind = 'direct'").get(conversation);
      return row && typeof row.contact === "string" ? { channel: String(row.channel), contact: row.contact } : null;
    },
    channelOf: (key: string): string | null =>
      (db.prepare("SELECT channel FROM conversations WHERE id = (SELECT conversation FROM inbox WHERE ref = ?)").get(key)?.channel as string | undefined) ?? null,
    /** The line that the bot's message `key` is. */
    lineOf: (conversation: string, key: string): string | null =>
      (db.prepare("SELECT message FROM outbox WHERE conversation = ? AND sent_ref = ?").get(conversation, key)?.message as string | null | undefined) ?? null,
    alreadyOut: (thread: string, message: string): boolean => db.prepare("SELECT 1 FROM outbox WHERE thread = ? AND message = ?").get(thread, message) !== undefined,
    leftAs(thread: string, message: string): LeftAs | null {
      const row = db.prepare("SELECT state, why FROM outbox WHERE thread = ? AND message = ? ORDER BY number LIMIT 1").get(thread, message);
      if (!row) return null;
      return row.state === "failed" ? { is: "failed", why: row.why as Undelivered } : { is: row.state === "sent" ? "sent" : "going" };
    },
    /** How many messages of the line did not leave, for as long as the outbox remembers them. */
    failedOf: (thread: string): number => Number(db.prepare("SELECT count(DISTINCT message) AS n FROM outbox WHERE thread = ? AND state = 'failed' AND message IS NOT NULL").get(thread)!.n),
    /** Whether the bot said anything there from then on, the server's word on its work included, sent or not. */
    saidSince: (conversation: string, at: number): boolean => db.prepare("SELECT 1 FROM outbox WHERE conversation = ? AND bot IS NOT NULL AND created_at >= ?").get(conversation, at) !== undefined,
    /** Whether an answer was handed over there from then on: a notice, or something the bot began, is none. */
    repliedSince: (conversation: string, at: number): boolean => db.prepare("SELECT 1 FROM outbox WHERE conversation = ? AND purpose = 'reply' AND created_at >= ?").get(conversation, at) !== undefined,
    /** The direct conversations with a bot that someone wrote in during the last day anything happened, the last first: the
     * day before the server stopped, however long ago that is. */
    lately: (): { conversation: string; channel: string; contact: string; bot: string }[] => db.prepare(`SELECT v.id AS conversation, v.channel, v.contact, v.owner AS bot FROM conversations v JOIN inbox i ON i.conversation = v.id
      WHERE v.kind = 'direct' AND v.owner IS NOT NULL GROUP BY v.id
      HAVING max(i.received_at) >= (SELECT max(at) FROM (SELECT max(received_at) AS at FROM inbox UNION ALL SELECT max(created_at) FROM outbox)) - ${DAY} ORDER BY max(i.received_at) DESC`)
      .all() as { conversation: string; channel: string; contact: string; bot: string }[],
    /** The groups someone called a bot in during that day, the last first. */
    latelyInGroups: (): string[] => db.prepare(`SELECT v.id FROM conversations v JOIN inbox i ON i.conversation = v.id WHERE v.kind = 'group' GROUP BY v.id
      HAVING max(i.received_at) >= (SELECT max(at) FROM (SELECT max(received_at) AS at FROM inbox UNION ALL SELECT max(created_at) FROM outbox)) - ${DAY} ORDER BY max(i.received_at) DESC`).all().map(({ id }) => String(id)),
    isGroup: (conversation: string): boolean => db.prepare("SELECT 1 FROM conversations WHERE id = ? AND kind = 'group'").get(conversation) !== undefined,
    /** When it left whole, the first time; null while it has not. */
    sentAt: (thread: string, message: string): number | null =>
      (db.prepare("SELECT min(settled_at) AS at FROM outbox WHERE thread = ? AND message = ? AND state = 'sent'").get(thread, message)?.at as number | null | undefined) ?? null,
  };
}
