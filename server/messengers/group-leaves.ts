// The groups a bot is still to leave: deleted here while their channel was down (spec 2026-12-27-96, U2). Of each, only
// what leaving takes is kept, the service's own id, sealed. Security invariant: nothing said there is kept meanwhile, nor
// of what was said before the bot left and arrives after.
import type { MessengerDb } from "./db.ts";
import type { Incoming } from "./driver.ts";

/** How long after leaving what was said before may still arrive. */
const LATE_MS = 24 * 60 * 60_000;

export interface GroupLeavesDeps {
  store: Pick<MessengerDb, "db" | "refOf" | "seal" | "open">;
  /** Has the account leave, by the service's own id of the group; false when it may still be there. */
  leave(channel: string, group: string): Promise<boolean>;
  /** The bot is out of one whose leaving was owed. */
  left?(channel: string, group: string): void;
  now?(): number;
}

export function createGroupLeaves({ store: { db, refOf, seal, open }, leave, left, now = Date.now }: GroupLeavesDeps) {
  const refIn = (channel: string, group: string) => refOf(`conversation/${channel}`, group);
  const rowOf = (channel: string, ref: string) => db.prepare("SELECT left_at FROM group_leaves WHERE channel = ? AND ref = ?").get(channel, ref);
  const drop = (channel: string, ref: string) => { db.prepare("DELETE FROM group_leaves WHERE channel = ? AND ref = ?").run(channel, ref); };
  const under = new Set<string>(), asking = new Set<string>();

  function add(channel: string, group: string): void {
    const ref = refIn(channel, group);
    db.prepare("INSERT INTO group_leaves (channel, ref, sealed) VALUES (?, ?, ?) ON CONFLICT (channel, ref) DO UPDATE SET left_at = NULL")
      .run(channel, ref, seal("group-leave", JSON.stringify([channel, ref]), group));
  }

  /** Has the bot leave each one still waiting; one the service does not let go is asked again the next time. */
  async function settle(channel: string): Promise<void> {
    if (under.has(channel)) return;
    under.add(channel);
    try {
      db.prepare("DELETE FROM group_leaves WHERE left_at < ?").run(now() - LATE_MS);
      for (const row of db.prepare("SELECT ref, sealed FROM group_leaves WHERE channel = ? AND left_at IS NULL").all(channel)) {
        const ref = String(row.ref);
        // Called off while another was being asked.
        if (!rowOf(channel, ref)) continue;
        const group = open("group-leave", JSON.stringify([channel, ref]), row.sealed as Uint8Array);
        if (!group) continue;
        asking.add(ref);
        if (!await leave(channel, group.toString("utf8")).finally(() => { asking.delete(ref); })) continue;
        db.prepare("UPDATE group_leaves SET left_at = ? WHERE channel = ? AND ref = ?").run(now(), channel, ref);
        left?.(channel, group.toString("utf8"));
      }
    } catch (error) {
      console.warn(`channels: a bot could not leave a deleted group yet (${channel}: ${error instanceof Error ? error.name : "unknown"})`);
    } finally { under.delete(channel); }
  }

  return {
    add,
    settle,
    /** The bot is to stay after all: the leaving is no longer owed. True when it was already being asked of the service,
     * which nothing calls back. */
    cancel(channel: string, group: string): boolean {
      const ref = refIn(channel, group);
      drop(channel, ref);
      return asking.has(ref);
    },
    /** Whether what the service tells of a group is to be let go, with nothing of it written. */
    heard(channel: string, message: Incoming): boolean {
      const ref = refIn(channel, message.conversation.id), row = rowOf(channel, ref);
      if (!row) return false;
      if (message.is === "left") { drop(channel, ref); left?.(channel, message.conversation.id); }
      // Since the bot left, so it was put there again: a group like any other.
      else if (row.left_at !== null && message.at > Number(row.left_at)) { drop(channel, ref); return false; }
      else if (row.left_at === null) {
        if (message.is === "moved") { add(channel, message.to); drop(channel, ref); }
        // It is heard, so the channel is up.
        void settle(channel);
      }
      return true;
    },
    /** The channel has another account, which is in none of them. */
    clear(channel: string): void { db.prepare("DELETE FROM group_leaves WHERE channel = ?").run(channel); },
  };
}
export type GroupLeaves = ReturnType<typeof createGroupLeaves>;
