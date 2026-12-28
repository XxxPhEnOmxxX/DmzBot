// Which bot has a direct conversation, passed from one to another (spec, section 7). The message that asked for it waits
// in the inbox again, so a stop of the server halfway loses neither, and who may answer it is asked as for any other.
import type { MessengerDb } from "./db.ts";
import type { PassedLine } from "./intake.ts";
import { openSender } from "./sender.ts";

export type Moved = "moved" | "not-owner" | "back-and-forth";
export interface Move {
  conversation: string;
  /** The bot that has it now, as whoever asks knows. */
  from: string;
  to: string;
  by: "bot" | "person";
  /** The message the other is to answer, by its key, and where the web has it; none: it waits for the next. */
  passed?: { key: string } & Omit<PassedLine, "turn">;
}

/** Bots pass a conversation there and back, and then someone has to write. */
const BY_BOTS = 2;

export function createOwners({ db, transaction, seal, open }: Pick<MessengerDb, "db" | "transaction" | "seal" | "open">) {
  // ponytail: kept in memory, so a restart lets two bots pass it on twice more.
  const passes = new Map<string, { last: number; times: number }>();
  const lastIn = (conversation: string) => Number(db.prepare("SELECT max(number) AS number FROM inbox WHERE conversation = ?").get(conversation)?.number ?? 0);

  function again(conversation: string, { key, thread, line }: NonNullable<Move["passed"]>): void {
    const row = db.prepare("SELECT i.number, i.at, i.sealed, k.id AS contact, k.sealed AS who FROM inbox i JOIN conversations v ON v.id = i.conversation JOIN contacts k ON k.id = v.contact WHERE i.conversation = ? AND i.ref = ?").get(conversation, key);
    const from = row && openSender({ open }, "contact", String(row.contact), row.who as Uint8Array);
    if (!row || !from || row.sealed !== null) throw new Error("The message of this conversation cannot be passed on now.");
    const kept = { is: "message", at: row.at, from, forwarded: false, missed: false, passed: { thread, line, turn: String(Date.now()) } satisfies PassedLine };
    db.prepare("UPDATE inbox SET sealed = ?, batch = NULL WHERE number = ?").run(seal("incoming", `inbox/${row.number}`, JSON.stringify(kept)), row.number);
  }

  return {
    ownerOf: (conversation: string): string | null => (db.prepare("SELECT owner FROM conversations WHERE id = ? AND kind = 'direct'").get(conversation)?.owner as string | null | undefined) ?? null,

    /** Throws, with nothing changed, when the message cannot be passed on. */
    move({ conversation, from, to, by, passed }: Move): Moved {
      const last = lastIn(conversation), had = passes.get(conversation), times = had?.last === last ? had.times : 0;
      if (by === "bot" && times >= BY_BOTS) return "back-and-forth";
      const moved = transaction(() => {
        const { changes } = db.prepare("UPDATE conversations SET owner = ?, owner_since = ? WHERE id = ? AND kind = 'direct' AND owner = ?").run(to, Date.now(), conversation, from);
        if (changes && passed) again(conversation, passed);
        return changes > 0;
      });
      if (moved && by === "bot") passes.set(conversation, { last, times: times + 1 });
      return moved ? "moved" : "not-owner";
    },
  };
}
export type Owners = ReturnType<typeof createOwners>;
