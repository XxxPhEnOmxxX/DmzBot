// The references of a contact: the one they go by, and those of the passing ids they were known by before the service said
// who they are. The conversations a bot had with them then are kept by those.
import type { MessengerDb } from "./db.ts";

type Db = Pick<MessengerDb["db"], "prepare">;

/** The contact `ref` is of now, or was of before. */
export const contactBy = (db: Db, channel: string, ref: string | null): string | null =>
  (db.prepare("SELECT id FROM contacts WHERE channel = ?1 AND ref = ?2 UNION ALL SELECT contact FROM contact_refs WHERE channel = ?1 AND ref = ?2").get(channel, ref)?.id as string | undefined) ?? null;

/** `ref` first, then what else that contact was known by. */
export const refsWith = (db: Db, channel: string, ref: string): string[] =>
  [ref, ...db.prepare("SELECT r.ref FROM contact_refs r JOIN contacts k ON k.id = r.contact WHERE k.channel = ? AND k.ref = ? ORDER BY r.rowid DESC").all(channel, ref).map((row) => String(row.ref))];
