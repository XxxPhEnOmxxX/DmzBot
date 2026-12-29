// Which bot has a direct conversation, passed from one to another (spec, section 7). What goes with it waits in the inbox as
// a message of its own, so a stop of the server halfway loses nothing, and who gets it is asked as it is handed over.
import { randomUUID } from "node:crypto";

import type { MessengerDb } from "./db.ts";
import type { PassedOn } from "./intake.ts";
import { openSender } from "./sender.ts";

export type Moved = "moved" | "not-owner" | "back-and-forth";
export interface Move {
  conversation: string;
  /** The bot that has it now, as whoever asks knows. */
  from: string;
  to: string;
  by: "bot" | "person";
  /** What they wrote and nobody answered yet, by the key it came with; none: the other waits for the next. */
  passed?: readonly ({ key: string } & PassedOn)[];
}

/** Bots pass a conversation there and back, and then someone has to write. */
const BY_BOTS = 2;

export function createOwners({ db, transaction, seal, open, refOf }: Pick<MessengerDb, "db" | "transaction" | "seal" | "open" | "refOf">) {
  // By the hour it came: what is passed on keeps the one of its message.
  const lastIn = (conversation: string) => Number(db.prepare("SELECT max(received_at) AS at FROM inbox WHERE conversation = ?").get(conversation)?.at ?? 0);

  function timesOf(conversation: string): number {
    const had = db.prepare("SELECT passes, passes_at AS last FROM conversations WHERE id = ?").get(conversation);
    return had?.last === lastIn(conversation) ? Number(had.passes) : 0;
  }

  /** It counts as received when `key` was: an answer to it is one to them, and what they asked for since holds. False when
   * `ref` is there already: it stays as long as the message it is about does (intake.ts). */
  function put(conversation: string, key: string, passed: PassedOn, ref = refOf(`passed/${conversation}`, randomUUID())): boolean {
    const row = db.prepare("SELECT i.at, i.received_at, k.id, k.sealed FROM inbox i JOIN conversations v ON v.id = i.conversation JOIN contacts k ON k.id = v.contact WHERE i.conversation = ? AND i.ref = ?").get(conversation, key);
    const from = row && openSender({ open }, "contact", String(row.id), row.sealed as Uint8Array);
    if (!row || !from) throw new Error("The message of this conversation is not known any more.");
    const { changes, lastInsertRowid: number } = db.prepare("INSERT INTO inbox (conversation, ref, at, received_at) VALUES (?, ?, ?, ?) ON CONFLICT (conversation, ref) DO NOTHING").run(conversation, ref, row.at!, row.received_at!);
    if (changes === 0) return false;
    db.prepare("UPDATE inbox SET sealed = ? WHERE number = ?").run(seal("incoming", `inbox/${number}`, JSON.stringify({ is: "message", at: row.at, from, forwarded: false, missed: false, passed })), number);
    return true;
  }

  return {
    ownerOf: (conversation: string): string | null => (db.prepare("SELECT owner FROM conversations WHERE id = ? AND kind = 'direct'").get(conversation)?.owner as string | null | undefined) ?? null,

    /** Why this bot, or a person, may not pass it on now; null: nothing stands in the way. */
    refusal(conversation: string, from: string, by: Move["by"]): Exclude<Moved, "moved"> | null {
      return this.ownerOf(conversation) !== from ? "not-owner" : by === "bot" && timesOf(conversation) >= BY_BOTS ? "back-and-forth" : null;
    },

    /** Throws, with nothing changed, when what goes with it cannot. The intake is woken after it. */
    move({ conversation, from, to, by, passed = [] }: Move): Moved {
      const last = lastIn(conversation), times = timesOf(conversation);
      if (by === "bot" && times >= BY_BOTS) return "back-and-forth";
      const moved = transaction(() => {
        const { changes } = db.prepare("UPDATE conversations SET owner = ?, owner_since = ? WHERE id = ? AND kind = 'direct' AND owner = ?").run(to, Date.now(), conversation, from);
        if (changes && by === "bot") db.prepare("UPDATE conversations SET passes = ?, passes_at = ? WHERE id = ?").run(times + 1, last, conversation);
        if (changes) for (const { key, ...one } of passed) put(conversation, key, one);
        return changes > 0;
      });
      return moved ? "moved" : "not-owner";
    },

    /** What a bot that no longer has it finished for them, or failed to, for whoever has it when it is handed over. A failure
     * with nothing to tell is kept once for each message and bot, across restarts: false when it was before. */
    finished(conversation: string, key: string, by: string, text: string, failed = false): boolean {
      const once = failed && text === "" ? refOf(`failed/${conversation}`, `${by}/${key}`) : undefined;
      return transaction(() => put(conversation, key, { what: "result", by, text, ...(failed ? { failed: true as const } : {}) }, once));
    },
  };
}
export type Owners = ReturnType<typeof createOwners>;
