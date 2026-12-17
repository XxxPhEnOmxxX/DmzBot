// Whose private chat a run of an automation is, on a server (ADR 0011, item 2.7): its author's, so what the run reaches
// is theirs and never the bot owner's; a person's own DmzBot's is that person's. Without an author it is nobody's chat.
// The one place where "who does this automation run for" is answered, for chats and for what a run may use.
import { CLOUD_NOBODY_KEY } from "../cloud-sharing.ts";
import { isPersonKey } from "../../shared/bot-access.ts";
import { personKey } from "../person-key.ts";
import { savedAuthor } from "./automation-authority.ts";

/** `ownerOfDmzBot` is what the bot says of the person it is the own DmzBot of (bot.defaultBot.person), if anyone. */
export const createAutomationPerson = (ownerOfDmzBot: (botId: string) => string | undefined) =>
  (botId: string, item: { createdBy?: string }): string => {
    const own = ownerOfDmzBot(botId)?.trim();
    if (own) return isPersonKey(own) ? own : personKey({ id: "", email: own });
    return savedAuthor(item.createdBy) ?? CLOUD_NOBODY_KEY;
  };

export interface RunAudienceDeps {
  /** Server mode. Off, no run is anyone else's. */
  perPerson: boolean;
  /** The person whose private chat the routine lives in (team-routines.ts homeOf). */
  home(routineId: string): string | null;
  item(routineId: string): { createdBy?: string } | undefined;
  runPerson(botId: string, item: { createdBy?: string }): string;
  ownerOf(botId: string): string | null;
  askedPerson(botId: string, threadId: string): string | null;
}

/** Whose a run's notices are. Security invariant: nothing of a run of someone else's reaches the bot's owner or their
 * Chief, even one that failed before it had a conversation of its own to keep it private. */
export function createRunAudience(deps: RunAudienceDeps) {
  /** The person this run is for, when that is someone other than the bot's owner; null otherwise, and for one with no author. */
  function another(run: { routineId: string; botId: string }): string | null {
    const item = deps.perPerson ? deps.item(run.routineId) : undefined;
    if (!item) return null;
    const person = deps.home(run.routineId) ?? deps.runPerson(run.botId, item);
    return person === CLOUD_NOBODY_KEY || person === deps.ownerOf(run.botId) ? null : person;
  }
  return {
    another,
    /** Whether a notice about this conversation would go to someone other than the person the run is for. */
    keptFromOwner(run: { routineId: string; botId: string }, botId: string, threadId: string): boolean {
      const person = another(run);
      return person !== null && deps.askedPerson(botId, threadId) !== person;
    },
  };
}
