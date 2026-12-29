// Whose each turn in a group is and what its answer quotes, by the key it was sent with: the inbox forgets a message once
// it is handed over, and both are asked after that, also once the server stopped in between.
import type { MessengerDb } from "./db.ts";
import type { Reach } from "./group-calls.ts";

/** `nobody`: the server wrote it, about something asked for before. `quotes`: the service's own id of the message. */
export interface GroupCaller { conversation: string; reach: Reach | { nobody: true }; quotes?: string;
  /** A batch being read: what the bot says at its end reaches nobody. */
  silent?: true }

const KEPT_MS = 7 * 24 * 60 * 60_000;

export function createGroupCallers({ db, seal, open }: Pick<MessengerDb, "db" | "seal" | "open">, now: () => number = Date.now) {
  const placeOf = (key: string) => `group-call/${key}`;
  const callers = {
    /** The first word counts: a turn that comes again is the same person's. */
    keep(key: string, { conversation, reach, quotes, silent }: GroupCaller): void {
      // Kept as an empty quote, which no service gives a message.
      const kept = silent ? "" : quotes;
      db.prepare("DELETE FROM group_calls WHERE at < ?").run(now() - KEPT_MS);
      db.prepare("INSERT OR IGNORE INTO group_calls (key, conversation, who, person, at, sealed) VALUES (?, ?, ?, ?, ?, ?)").run(
        key, conversation, "person" in reach ? "person" : "outsider" in reach ? "outsider" : "nobody", "person" in reach ? reach.person : null, now(), kept === undefined ? null : seal("group-call", placeOf(key), kept),
      );
    },
    of(key: string): GroupCaller | null {
      const row = db.prepare("SELECT conversation, who, person, sealed FROM group_calls WHERE key = ?").get(key);
      if (!row) return null;
      const quotes = row.sealed === null ? null : open("group-call", placeOf(key), row.sealed as Uint8Array);
      return {
        conversation: String(row.conversation), reach: row.who === "person" ? { person: String(row.person) } : row.who === "outsider" ? { outsider: true } : { nobody: true },
        ...(quotes?.length ? { quotes: quotes.toString("utf8") } : quotes ? { silent: true as const } : {}),
      };
    },
    /** Where what the bot says at the end of the turn of this key goes; `traced`: where the message of the key came in. */
    answeredIn(key: string, traced: string | null): string | null {
      const caller = callers.of(key);
      return caller?.silent ? null : traced ?? caller?.conversation ?? null;
    },
  };
  return callers;
}
export type GroupCallers = ReturnType<typeof createGroupCallers>;
