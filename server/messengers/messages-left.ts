// What strangers leave for the owner of a personal bot (spec 2026-12-27-97, section 7). No model reads it on the way in.
// Security invariants: it is stored sealed, a file is only its kind and name, and what is over a limit is not stored.
import type { MessengerDb } from "./db.ts";
import type { MediaKind } from "./driver.ts";
import { shownName } from "./sender.ts";

export interface LeftWords { text?: string; files?: readonly { kind: MediaKind; name?: string }[] }
/** `ref`: of who left it, in the space of the channel. */
export interface Left extends LeftWords { number: number; ref: string; name: string; at: number }
/** "over": past what one may leave. "full": past how many may in the channel. */
export type Kept = "kept" | "over" | "full";

const DAY = 86_400_000;
/** Then it is deleted (U5). */
const KEPT_MS = 30 * DAY;
const EACH_MESSAGES = 3, EACH_CHARACTERS = 1_000, STRANGERS = 20;
const FILES = 10;

export function createMessagesLeft({ db, seal, open }: Pick<MessengerDb, "db" | "seal" | "open">) {
  const bound = (channel: string, number: number) => `${channel}/${number}`;
  const expire = () => { db.prepare("DELETE FROM messages_left WHERE at <= ?").run(Date.now() - KEPT_MS); };
  const read = (channel: string, row: Record<string, unknown>): Left[] => {
    const number = Number(row.number), opened = open("message-left", bound(channel, number), row.sealed as Uint8Array);
    return opened ? [{ number, ref: String(row.ref), at: Number(row.at), ...(JSON.parse(opened.toString("utf8")) as LeftWords & { name: string }) }] : [];
  };
  const rowsOf = (channel: string) => db.prepare("SELECT number, ref, sealed, at FROM messages_left WHERE channel = ? ORDER BY number").all(channel);

  return {
    add(channel: string, ref: string, name: string, { text, files }: LeftWords): Kept {
      expire();
      const since = Date.now() - DAY;
      const own = rowsOf(channel).filter((row) => row.ref === ref && Number(row.at) > since).flatMap((row) => read(channel, row));
      if (own.length >= EACH_MESSAGES) return "over";
      if (!own.length && Number(db.prepare("SELECT count(DISTINCT ref) AS n FROM messages_left WHERE channel = ? AND at > ?").get(channel, since)!.n) >= STRANGERS) return "full";
      const room = EACH_CHARACTERS - own.reduce((sum, one) => sum + [...one.text ?? ""].length, 0);
      const words = [...text ?? ""].slice(0, Math.max(room, 0)).join("");
      if (!words && !files?.length) return "over";
      const kept = { name: shownName(name), ...(words ? { text: words } : {}), ...(files?.length ? { files: files.slice(0, FILES).map((file) => ({ kind: file.kind, ...(file.name ? { name: shownName(file.name) } : {}) })) } : {}) };
      const number = Number(db.prepare("INSERT INTO messages_left (channel, ref, sealed, at) VALUES (?, ?, x'00', ?)").run(channel, ref, Date.now()).lastInsertRowid);
      db.prepare("UPDATE messages_left SET sealed = ? WHERE number = ?").run(seal("message-left", bound(channel, number), JSON.stringify(kept)), number);
      return "kept";
    },

    /** The oldest first. */
    list(channel: string): Left[] {
      expire();
      return rowsOf(channel).flatMap((row) => read(channel, row));
    },

    /** How it stands for its owner: how much waits, whether some of it was not told yet, when they were last told, and
     * when the oldest of what they were told about came. */
    pending(channel: string): { total: number; untold: boolean; told: number | null; since: number | null } {
      expire();
      const row = db.prepare("SELECT count(*) AS total, count(*) - count(told_at) AS untold, max(told_at) AS told, min(at) FILTER (WHERE told_at IS NOT NULL) AS since FROM messages_left WHERE channel = ?").get(channel)!;
      return { total: Number(row.total), untold: Number(row.untold) > 0, told: row.told as number | null, since: row.since as number | null };
    },
    told(channel: string): void {
      db.prepare("UPDATE messages_left SET told_at = ? WHERE channel = ?").run(Date.now(), channel);
    },

    /** Who was answered or ignored leaves the list. */
    drop(channel: string, ref: string): void {
      db.prepare("DELETE FROM messages_left WHERE channel = ? AND ref = ?").run(channel, ref);
    },
  };
}
export type MessagesLeft = ReturnType<typeof createMessagesLeft>;
