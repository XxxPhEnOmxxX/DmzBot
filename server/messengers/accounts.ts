// Which account of the service a channel is of. When it becomes another one, whoever was linked on that channel says again,
// on the web, that they are still they, and what waited to leave does not leave by the new one.
// Security invariant: the account changes only when a person who may connect the channel asked for it (supervisor.ts).
import type { MessengerDb } from "./db.ts";
import type { Sender } from "./driver.ts";

/** What a connection keeps of its account, whatever becomes of the session. */
export interface Notebook { read(): Buffer | null; write(value: Buffer): void }

export function createAccounts({ db, transaction, seal, open, refOf }: Pick<MessengerDb, "db" | "transaction" | "seal" | "open" | "refOf">, now: () => number = Date.now) {
  const rowOf = (channel: string) => db.prepare("SELECT ref, changed_at, sealed FROM accounts WHERE channel = ?").get(channel) as { ref: string; changed_at: number; sealed: Uint8Array | null } | undefined;
  /** Whether `at` was in the time of the account before this one. */
  const before = (channel: string, at: number): boolean => {
    const changed = rowOf(channel)?.changed_at ?? 0;
    return changed > 0 && at <= changed;
  };
  /** The notebook of each account the channel has had, by its reference: going to another account and back starts nothing over. */
  const notebooks = (channel: string, sealed: Uint8Array | null | undefined): Record<string, string> => {
    if (!sealed) return {};
    const opened = open("account", channel, sealed);
    if (!opened) throw new Error("The notebook of a channel could not be opened.");
    return JSON.parse(opened.toString()) as Record<string, string>;
  };

  return {
    /** The notebook of the account the channel is of from here on. Null when it is another than before and `changed` is
     * null, since nobody asked for that. `changed` runs with the change: when it throws, nothing changed. */
    take(channel: string, id: string, changed: (() => void) | null): Notebook | null {
      const ref = refOf(`account/${channel}`, id);
      const taken = transaction(() => {
        const had = rowOf(channel);
        if (had?.ref === ref) return true;
        if (!had) {
          db.prepare("INSERT INTO accounts (channel, ref, changed_at) VALUES (?, ?, 0)").run(channel, ref);
          return true;
        }
        if (!changed) return false;
        db.prepare("UPDATE accounts SET ref = ?, changed_at = ? WHERE channel = ?").run(ref, now(), channel);
        db.prepare("DELETE FROM reconfirmed WHERE channel = ?").run(channel);
        changed();
        return true;
      });
      if (!taken) return null;
      const mine = () => {
        const row = rowOf(channel);
        if (row?.ref !== ref) throw new Error("This channel is of another account now.");
        return notebooks(channel, row.sealed);
      };
      return {
        read() { const kept = mine(); return Object.hasOwn(kept, ref) ? Buffer.from(kept[ref]!, "base64") : null; },
        write(value) {
          transaction(() => {
            const all = { ...mine(), [ref]: value.toString("base64") };
            db.prepare("UPDATE accounts SET sealed = ? WHERE channel = ?").run(seal("account", channel, JSON.stringify(all)), channel);
          });
        },
      };
    },

    before,

    /** Whether the sender is the account of one of these channels, all of one service; null when that could not be read. A
     * channel that never said its account is not one that could not be read. */
    ours(channels: readonly string[], sender: Pick<Sender, "id" | "aliases">): boolean | null {
      try {
        const ids = [sender.id, ...sender.aliases ?? []];
        return channels.some((channel) => { const ref = rowOf(channel)?.ref; return ids.some((id) => refOf(`account/${channel}`, id) === ref); });
      } catch { return null; }
    },

    /** Whether an identity linked at `since` has still to be confirmed there. `ref`: whose, in the channel's identity space. */
    waits(channel: string, ref: string, since: number): boolean {
      return before(channel, since) && db.prepare("SELECT 1 FROM reconfirmed WHERE channel = ? AND ref = ?").get(channel, ref) === undefined;
    },

    confirm(channel: string, ref: string): void {
      db.prepare("INSERT INTO reconfirmed (channel, ref, at) VALUES (?, ?, ?) ON CONFLICT (channel, ref) DO UPDATE SET at = excluded.at").run(channel, ref, now());
    },
  };
}
export type Accounts = ReturnType<typeof createAccounts>;
