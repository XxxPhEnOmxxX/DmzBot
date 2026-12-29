// Ends and deletes the conversations of some lines, of whoever they are with: a contact (messenger-contact.ts) or a group
// of a messenger (messenger-group-forget.ts).
import type { WorkLines } from "../work-lines/lines.ts";

export interface LineEndingDeps {
  /** Stops the turn that runs there, and ends the session with what is still owed in it. `person`: who asked, by key. */
  endSession(bot: string, threadId: string, person: string | null): Promise<void>;
  busy(bot: string, threadId: string): boolean;
  /** Moves the files made in these conversations away. Rejects when some are still there. */
  dropFiles(threadIds: string[]): Promise<void>;
  /** Deletes conversations as a person's own deletion does, with their notes and files (host/delete-leftovers.ts). */
  deleteTasks(bot: string, threadIds: string[]): unknown;
}
export interface FoundLine { bot: string; line: string; sessions: readonly { thread: string; endedAt: number | null }[] }
/** How long a turn told to stop may take, and how often it is looked at. */
const STOPPING_MS = 10_000, LOOK_MS = 100;

export function createLineEnding({ endSession, busy, dropFiles, deleteTasks }: LineEndingDeps) {
  async function end(open: readonly { bot: string; thread: string }[], person: string | null): Promise<void> {
    const failed = (await Promise.allSettled(open.map(({ bot, thread }) => endSession(bot, thread, person)))).find((one) => one.status === "rejected");
    if (failed) throw failed.reason;
  }

  return {
    end,
    /** Ends what is open in them and deletes their conversations. Rejects, with the others gone, when one did not end;
     * asked again, it goes on. */
    async erase(registry: Pick<WorkLines, "forgetEmpty" | "sessionsOf">, found: readonly FoundLine[], person: string | null): Promise<void> {
      const open = found.flatMap(({ bot, sessions }) => sessions.filter(({ endedAt }) => endedAt === null).map(({ thread }) => ({ bot, thread })));
      const ending = await end(open, person).then(() => null, (error: unknown) => ({ error }));
      const works = () => found.some(({ bot, sessions }) => sessions.some(({ thread }) => busy(bot, thread)));
      if (!ending) for (const until = Date.now() + STOPPING_MS; works() && Date.now() < until;) await new Promise((look) => { setTimeout(look, LOOK_MS); });
      let stays = false;
      for (const { bot, line } of found) {
        const sessions = registry.sessionsOf(line), going = sessions.filter(({ thread, endedAt }) => endedAt !== null && !busy(bot, thread)).map(({ thread }) => thread);
        // Before the conversations, which are all that says which files are theirs.
        if (going.length) { await dropFiles(going); deleteTasks(bot, going); }
        else if (!sessions.length) registry.forgetEmpty(line);
        stays ||= going.length < sessions.length;
      }
      if (ending) throw ending.error;
      if (stays) throw new Error("A conversation is still working.");
    },
  };
}
export type LineEnding = ReturnType<typeof createLineEnding>;
