// The ids of a group: the one the service calls it by now, and every one it had before (spec 2026-12-27-96, section 9).
// Security invariant: only the service, saying that one goes on as the other, makes two ids one group; never a name.
import type { MessengerDb } from "./db.ts";

type Db = Pick<MessengerDb, "db">;

/** A group, by any id that ever pointed to it; `by`: the one it goes by. */
export function groupBy({ db }: Db, channel: string, ref: string): { id: string; by: string } | null {
  const row = db.prepare("SELECT c.id, c.ref FROM group_ids g JOIN conversations c ON c.id = g.conversation WHERE g.channel = ? AND g.ref = ?").get(channel, ref);
  return row ? { id: String(row.id), by: String(row.ref) } : null;
}

/** Where the service's ids of the messages of a conversation are its own. A group that got another id begins its numbers
 * again, so what came by each of its ids is apart. `by`: the reference of that id; without it, the one it goes by. */
export function numberingOf({ db }: Db, conversation: string, by?: string): string {
  const first = db.prepare("SELECT ref FROM group_ids WHERE conversation = ? ORDER BY rowid LIMIT 1").get(conversation)?.ref;
  const now = first === undefined ? undefined : by ?? db.prepare("SELECT ref FROM conversations WHERE id = ?").get(conversation)?.ref;
  return first === now ? `message/${conversation}` : `message/${conversation}/${String(now)}`;
}

export interface GroupMovesDeps {
  store: Pick<MessengerDb, "db" | "seal" | "open" | "refOf">;
  /** Whether somebody ever decided on this group. */
  decided(group: string): boolean;
}
/** "same": it goes by that one now, with all that was its own. "taken": that is another group, which somebody decided on. */
export type Moved = { is: "nothing" } | { is: "same" | "taken"; group: string };

export function createGroupMoves({ store, decided }: GroupMovesDeps) {
  const { db, seal, open, refOf } = store;
  const refIn = (channel: string, id: string) => refOf(`conversation/${channel}`, id);
  /** The group that goes by that id now. */
  const now = (channel: string, id: string): string | null => { const ref = refIn(channel, id), found = groupBy(store, channel, ref); return found?.by === ref ? found.id : null; };

  return {
    now,
    /** The group of `from` goes on as `to`. Inside a transaction. */
    moved(channel: string, from: string, to: string): Moved {
      const group = now(channel, from), ref = refIn(channel, to), there = groupBy(store, channel, ref);
      if (group === null || there?.id === group) return { is: "nothing" };
      if (there && decided(there.id)) return { is: "taken", group };
      // Heard of by its new id first, and nothing was decided on it: nothing of it was kept.
      if (there) db.prepare("DELETE FROM conversations WHERE id = ?").run(there.id);
      const had = db.prepare("SELECT ref, sealed FROM conversations WHERE id = ?").get(group)!, opened = open("conversation", group, had.sealed as Uint8Array);
      const { name } = (opened ? JSON.parse(opened.toString("utf8")) : {}) as { name?: string };
      db.prepare("UPDATE conversations SET ref = ?, sealed = ? WHERE id = ?").run(ref, seal("conversation", group, JSON.stringify({ id: to, ...(name === undefined ? {} : { name }) })), group);
      db.prepare("INSERT INTO group_ids (channel, ref, conversation) VALUES (?, ?, ?)").run(channel, ref, group);
      db.prepare("UPDATE sessions SET conversation = ? WHERE channel = ? AND conversation = ?").run(ref, channel, had.ref!);
      // By that number there is another message there, or none.
      db.prepare("UPDATE group_calls SET sealed = NULL WHERE conversation = ?").run(group);
      return { is: "same", group };
    },
  };
}
export type GroupMoves = ReturnType<typeof createGroupMoves>;
