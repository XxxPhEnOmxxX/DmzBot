// Whose each turn in a group is and what its answer quotes, by the key it was sent with: the inbox forgets a message once
// it is handed over, and both are asked after that, also once the server stopped in between.
import type { MessengerDb } from "./db.ts";
import type { Reach } from "./group-calls.ts";

/** `nobody`: the server wrote it, about something asked for before. `quotes`: the service's own id of the message. */
export interface GroupCaller { conversation: string; reach: Reach | { nobody: true }; quotes?: string }

const KEPT_MS = 7 * 24 * 60 * 60_000;

export function createGroupCallers({ db, seal, open }: Pick<MessengerDb, "db" | "seal" | "open">, now: () => number = Date.now) {
  const placeOf = (key: string) => `group-call/${key}`;
  return {
    /** The first word counts: a turn that comes again is the same person's. */
    keep(key: string, { conversation, reach, quotes }: GroupCaller): void {
      db.prepare("DELETE FROM group_calls WHERE at < ?").run(now() - KEPT_MS);
      db.prepare("INSERT OR IGNORE INTO group_calls (key, conversation, who, person, at, sealed) VALUES (?, ?, ?, ?, ?, ?)").run(
        key, conversation, "person" in reach ? "person" : "outsider" in reach ? "outsider" : "nobody", "person" in reach ? reach.person : null, now(), quotes === undefined ? null : seal("group-call", placeOf(key), quotes),
      );
    },
    of(key: string): GroupCaller | null {
      const row = db.prepare("SELECT conversation, who, person, sealed FROM group_calls WHERE key = ?").get(key);
      if (!row) return null;
      const quotes = row.sealed === null ? null : open("group-call", placeOf(key), row.sealed as Uint8Array);
      return {
        conversation: String(row.conversation), reach: row.who === "person" ? { person: String(row.person) } : row.who === "outsider" ? { outsider: true } : { nobody: true },
        ...(quotes ? { quotes: quotes.toString("utf8") } : {}),
      };
    },
  };
}
export type GroupCallers = ReturnType<typeof createGroupCallers>;
