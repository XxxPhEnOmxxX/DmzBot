// What strangers leave for the owner of a personal bot (spec 2026-12-27-97, section 7). No model reads it on the way in.
// Security invariants: it is stored sealed, a file is only its kind and name, and what is over a limit is not stored.
import type { MessengerDb } from "./db.ts";
import type { MediaKind } from "./driver.ts";
import { shownName } from "./sender.ts";

/** Why a voice note left is not in words: the channel takes no files, the bot that reads has no permission for them,
 * it is not the first of the day, it is longer than what is transcribed, or nobody could transcribe it. */
export type Unheard = "no-files" | "no-permission" | "daily-limit" | "too-long" | "failed";
/** `said`: the words of a voice note, apart from what they wrote: given only to a bot with permission for files. */
export interface LeftWords { text?: string; files?: readonly { kind: MediaKind; name?: string; unheard?: Unheard; said?: string }[] }
/** `ref`: of who left it, in the space of the channel. */
export interface Left extends LeftWords { number: number; ref: string; name: string; at: number }
export interface LeftSettings { off: boolean; /** How long at least between notices; null: an hour, or a day with none answered. */ every: number | null }
/** "over": past what one may leave. "full": past how many may in the channel. */
export type Kept = "kept" | "over" | "full";

const DAY = 86_400_000;
/** Then it is deleted (U5). */
export const KEPT_MS = 30 * DAY;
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

  const settings = (channel: string): LeftSettings => {
    const row = db.prepare("SELECT off, every FROM left_settings WHERE channel = ?").get(channel);
    return { off: row?.off === 1, every: (row?.every as number | null | undefined) ?? null };
  };
  /** Only how many: nothing of them is kept. Counted for a day from the first. */
  const past = (channel: string, why: "over" | "full"): Kept => {
    const now = Date.now();
    db.prepare(`INSERT INTO left_settings (channel, excess, excess_at) VALUES (?, 1, ?) ON CONFLICT (channel) DO UPDATE SET
      excess = CASE WHEN excess_at > ? THEN excess + 1 ELSE 1 END, excess_at = CASE WHEN excess_at > ? THEN excess_at ELSE ? END`).run(channel, now, now - DAY, now - DAY, now);
    return why;
  };

  return {
    settings,
    configure(channel: string, { off, every }: Partial<LeftSettings>): void {
      db.prepare("INSERT OR IGNORE INTO left_settings (channel) VALUES (?)").run(channel);
      if (off !== undefined) db.prepare("UPDATE left_settings SET off = ? WHERE channel = ?").run(off ? 1 : 0, channel);
      if (every !== undefined) db.prepare("UPDATE left_settings SET every = ? WHERE channel = ?").run(every, channel);
    },
    excess(channel: string): number {
      return Number(db.prepare("SELECT excess FROM left_settings WHERE channel = ? AND excess_at > ?").get(channel, Date.now() - DAY)?.excess ?? 0);
    },
    /** What waited of them goes, and nothing more of theirs is kept. */
    ignore(channel: string, ref: string): void {
      db.prepare("INSERT OR IGNORE INTO left_ignored (channel, ref, at) VALUES (?, ?, ?)").run(channel, ref, Date.now());
      db.prepare("DELETE FROM messages_left WHERE channel = ? AND ref = ?").run(channel, ref);
    },
    add(channel: string, ref: string, name: string, { text, files }: LeftWords): Kept {
      expire();
      if (db.prepare("SELECT 1 FROM left_ignored WHERE channel = ? AND ref = ?").get(channel, ref)) return "over";
      const since = Date.now() - DAY;
      const own = rowsOf(channel).filter((row) => row.ref === ref && Number(row.at) > since).flatMap((row) => read(channel, row));
      if (own.length >= EACH_MESSAGES) return past(channel, "over");
      if (!own.length && Number(db.prepare("SELECT count(DISTINCT ref) AS n FROM messages_left WHERE channel = ? AND at > ?").get(channel, since)!.n) >= STRANGERS) return past(channel, "full");
      const length = (said = "") => [...said].length;
      let room = EACH_CHARACTERS - own.reduce((sum, one) => sum + length(one.text) + (one.files ?? []).reduce((all, file) => all + length(file.said), 0), 0);
      const fits = (said: string) => { const part = [...said].slice(0, Math.max(room, 0)).join(""); room -= length(part); return part; };
      const words = fits(text ?? "");
      if (!words && !files?.length) return past(channel, "over");
      const kept = { name: shownName(name), ...(words ? { text: words } : {}), ...(files?.length ? { files: files.slice(0, FILES).map((file) => { const said = fits(file.said ?? ""); return { kind: file.kind, ...(file.name ? { name: shownName(file.name) } : {}), ...(file.unheard ? { unheard: file.unheard } : {}), ...(said ? { said } : {}) }; }) } : {}) };
      const number = Number(db.prepare("INSERT INTO messages_left (channel, ref, sealed, at) VALUES (?, ?, x'00', ?)").run(channel, ref, Date.now()).lastInsertRowid);
      db.prepare("UPDATE messages_left SET sealed = ? WHERE number = ?").run(seal("message-left", bound(channel, number), JSON.stringify(kept)), number);
      return "kept";
    },

    /** Whether a voice note of theirs is kept from the last day. */
    voiceToday(channel: string, ref: string): boolean {
      const since = Date.now() - DAY;
      return rowsOf(channel).filter((row) => row.ref === ref && Number(row.at) > since).flatMap((row) => read(channel, row)).some(({ files }) => files?.some(({ kind }) => kind === "voice"));
    },
    /** Whether one more voice note of theirs would be kept: asked before it is fetched. One a day from each. */
    voiceRoom(channel: string, ref: string): boolean {
      expire();
      if (db.prepare("SELECT 1 FROM left_ignored WHERE channel = ? AND ref = ?").get(channel, ref)) return false;
      const since = Date.now() - DAY;
      const own = rowsOf(channel).filter((row) => row.ref === ref && Number(row.at) > since).flatMap((row) => read(channel, row));
      if (own.length >= EACH_MESSAGES || own.some(({ files }) => files?.some(({ kind }) => kind === "voice"))) return false;
      return own.length > 0 || Number(db.prepare("SELECT count(DISTINCT ref) AS n FROM messages_left WHERE channel = ? AND at > ?").get(channel, since)!.n) < STRANGERS;
    },

    /** The channels something is kept of; what is past its time goes on the way. */
    channels(): string[] {
      expire();
      return db.prepare("SELECT channel FROM messages_left UNION SELECT channel FROM left_settings UNION SELECT channel FROM left_ignored").all().map((row) => String(row.channel));
    },
    /** All that is kept of a channel. */
    forget(channel: string): void {
      for (const table of ["messages_left", "left_settings", "left_ignored"]) db.prepare(`DELETE FROM ${table} WHERE channel = ?`).run(channel);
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
