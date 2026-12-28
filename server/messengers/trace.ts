// Which conversation a message came by, and which line of the web one is: asked of messengers.db by references that only
// its key makes, so nobody names a conversation by guessing.
import type { MessengerDb } from "./db.ts";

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
    /** When it left whole, the first time; null while it has not. */
    sentAt: (thread: string, message: string): number | null =>
      (db.prepare("SELECT min(settled_at) AS at FROM outbox WHERE thread = ? AND message = ? AND state = 'sent'").get(thread, message)?.at as number | null | undefined) ?? null,
  };
}
