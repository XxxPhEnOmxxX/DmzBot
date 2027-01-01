// Where each message of a group went in the rows of the lines it was handed to, so that one deleted after it was read is
// taken out of them (spec 2026-12-27-96, section 5). A row with no thread says only that the message was deleted.
// Security invariant: an id that says nothing and a place in a row, never a word, a name or a number.
import type { DatabaseSync } from "node:sqlite";

export interface GroupBlock { ref: string; position: number; quoted: boolean; at: number }
export interface DueBlock { sendId: string; position: number; quoted: boolean }

export function createGroupBlocks(db: DatabaseSync) {
  const insert = (conversation: string, ref: string, thread: string, sendId: string, position: number, quoted: boolean, at: number) =>
    db.prepare("INSERT OR IGNORE INTO group_blocks (conversation, ref, thread, send_id, position, quoted, at) VALUES (?, ?, ?, ?, ?, ?, ?)").run(conversation, ref, thread, sendId, position, quoted ? 1 : 0, at);
  return {
    keep(conversation: string, thread: string, sendId: string, blocks: readonly GroupBlock[]): void {
      for (const { ref, position, quoted, at } of blocks) insert(conversation, ref, thread, sendId, position, quoted, at);
    },
    deleted(conversation: string, ref: string, at: number): void { insert(conversation, ref, "", "", 0, false, at); },
    /** The lines this message went in. */
    threads: (conversation: string, ref: string): string[] =>
      db.prepare("SELECT DISTINCT thread FROM group_blocks WHERE conversation = ? AND ref = ? AND thread != ''").all(conversation, ref).map((row) => String(row.thread)),
    /** What is to be out of the rows of this line. */
    due: (thread: string): DueBlock[] =>
      db.prepare("SELECT b.send_id, b.position, b.quoted FROM group_blocks b WHERE b.thread = ? AND EXISTS (SELECT 1 FROM group_blocks d WHERE d.conversation = b.conversation AND d.ref = b.ref AND d.thread = '') ORDER BY b.send_id, b.position, b.quoted")
        .all(thread).map((row) => ({ sendId: String(row.send_id), position: Number(row.position), quoted: row.quoted === 1 })),
    /** What is as old as the term goes (messenger-group-expiry.ts), with the rows it points into. */
    expire(before: number): void { db.prepare("DELETE FROM group_blocks WHERE at <= ?").run(before); },
  };
}
export type GroupBlocks = ReturnType<typeof createGroupBlocks>;
