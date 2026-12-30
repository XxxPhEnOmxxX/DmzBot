// "Delete group" (spec 2026-12-27-96, U2): the bot leaves it, and then all that is kept of it goes, in every bot.
// The group's own rows go last, so what failed halfway is still there to be asked again.
import { MessengerError } from "../identity/messengers.ts";
import type { MessengerGroups } from "../identity/messenger-groups.ts";
import type { MessengerDb } from "../messengers/db.ts";

export interface GroupForgetDeps {
  store: Pick<MessengerDb, "db">;
  groups: Pick<MessengerGroups, "group" | "forget">;
  /** Has the bot leave; false when the service did not let it. */
  leave(group: string): Promise<boolean>;
  /** Writes down that it is to leave once its channel is back; false while the channel is up, where it was to leave now. */
  later(group: string): boolean;
  /** Ends what is under way there, so that nothing more leaves or is called. */
  out(group: string): void;
  /** What waits to be read there, and what was fetched for it. */
  empty(group: string): void;
  /** Deletes its conversations with every bot, with the notes and the files of each. Rejects when one could not go.
   * `by`: the person's id, here and below. */
  erase(group: string, by: string): Promise<void>;
}

export const createGroupForget = ({ store: { db }, groups, leave, later, out, empty, erase }: GroupForgetDeps) => async (group: string, by: string): Promise<void> => {
  if (groups.group(group)?.state !== "out") {
    // Security: nothing goes while the bot would go on hearing it. With the channel down it hears nothing, and what is
    // told of the group when it is back is let go until it has left (messengers/group-leaves.ts).
    if (!await leave(group) && !later(group)) throw new MessengerError("leave");
    out(group);
  }
  empty(group);
  await erase(group, by);
  groups.forget(by, group);
  db.prepare("DELETE FROM conversations WHERE id = ? AND kind = 'group'").run(group);
};
