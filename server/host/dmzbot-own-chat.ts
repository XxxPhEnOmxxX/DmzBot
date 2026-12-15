// A Team Cloud member's or server person's own DmzBot: its main chat is that person's, the way a chat they open is. Security: so it is
// private to them, an admin included, and the notes it wrote into the bot's own folder before (which anyone who sees
// the bot may read) move to their own layer the first time.
import { layerId, memberAudience } from "../audience.ts";
import { isPersonKey } from "../../shared/bot-access.ts";
import { defaultBotPerson, type DefaultBotFields } from "../../shared/default-bot.ts";

export interface DmzBotOwnChatDeps {
  bots(): ReadonlyArray<{ id: string; threadId: string } & DefaultBotFields>;
  starters: { get(threadId: string): string | undefined; set(threadId: string, person: string): void };
  personKey(email: string): string;
  moveNotes(from: string, to: string, person: string): Promise<unknown>;
}

export function createDmzBotOwnChat(deps: DmzBotOwnChatDeps) {
  /** Marks the main chat as its person's at once; the notes follow, before anything else writes there. */
  const claim = (bot: { id: string; threadId: string } & DefaultBotFields): Promise<unknown> | null => {
    const entry = defaultBotPerson(bot);
    if (!entry || deps.starters.get(bot.threadId) !== undefined) return null;
    // A server person's mark is already their key, with the case it has; only an address is turned into one.
    const person = isPersonKey(entry) ? entry : deps.personKey(entry);
    deps.starters.set(bot.threadId, person);
    return deps.moveNotes(bot.id, layerId(bot.id, memberAudience(person)), person);
  };
  return {
    claim,
    /** At start, for the DmzBots made before their main chat was their person's. */
    claimAll(): Promise<number> {
      const moving = deps.bots().map(claim).filter((move): move is Promise<unknown> => move !== null);
      return Promise.all(moving).then(() => moving.length);
    },
  };
}
