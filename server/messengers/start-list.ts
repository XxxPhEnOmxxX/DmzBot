// What bots started on a channel, for who manages it (server/routes/messengers.ts). Security invariant: nothing here says
// whom it was to, in which conversation or with what words; the id is the one the audit has.
import type { DatabaseSync } from "node:sqlite";

import type { MessengerStartView } from "../../shared/messengers.ts";

const PAGE = 50;

/** As the tables have it: the bot by its id, and who ordered it as the server's record of the turn has them. */
export type ListedStart = Omit<MessengerStartView, "bot"> & { bot: string | null };

/** The newest first, after the start with that id; null when the channel has no such start. */
export function listStarts(db: DatabaseSync, channel: string, after: string | null, { now, botOfLink, page = PAGE }: { now: number; botOfLink(link: string): string | null; page?: number }): { starts: ListedStart[]; next: string | null } | null {
  const from = after === null ? Number.MAX_SAFE_INTEGER : db.prepare("SELECT rowid AS row FROM starts WHERE id = ? AND channel = ?").get(after, channel)?.row;
  if (from === undefined) return null;
  // In the order they were written down, which two of one instant share with no one.
  const rows = db.prepare(`SELECT s.id, s.at, s.link, s.way, s.by, s.fresh, s.left_as, o.bot, o.purpose, o.state, o.due_at, o.why
    FROM starts s LEFT JOIN outbox o ON o.id = s.out WHERE s.channel = ? AND s.rowid < ? ORDER BY s.rowid DESC LIMIT ?`).all(channel, from, page + 1);
  const starts = rows.slice(0, page).map((row): ListedStart => {
    const waiting = row.state === "waiting" || row.state === "sending", way = row.way as ListedStart["way"], due = Number(row.due_at);
    return {
      id: String(row.id), at: Number(row.at), bot: (row.bot as string | null) ?? botOfLink(String(row.link)), way, by: way === "order" ? row.by as string | null : null,
      // The outbox forgets what ended a month ago, and all of a contact who is deleted.
      to: row.purpose === null ? null : row.purpose === "notify-user" ? "user" : "contact", fresh: row.fresh === 1,
      state: waiting ? "waiting" : row.state as "sent" | "failed" | null, left: row.state === "sent" && (row.left_as === "free" || row.left_as === "template") ? row.left_as : null, until: waiting && due > now ? due : null, why: row.state === "failed" ? row.why as string | null : null,
    };
  });
  return { starts, next: rows.length > page ? starts.at(-1)!.id : null };
}
