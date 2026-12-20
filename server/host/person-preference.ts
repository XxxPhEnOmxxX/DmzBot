// Whose About me a preference saved in a turn goes to (memory-forget.ts `prefer`): the person whose own words began this
// work, so one line there, which every bot reads in their work, replaces telling each bot. That is the person the turn
// acts for (acting-person.ts): their own message, or work handed on from it, and nobody's once another person's words
// joined. A routine, a webhook, an outside app and a bot's own work save no one's preference.
import type { AboutMe } from "../about-me.ts";
import { layerId, memberAudience } from "../audience.ts";
import type { PreferenceTarget } from "../memory-forget.ts";
import { clearForgotten } from "../profile-learned.ts";

type Turn = { threadId: string; generation: string };

export interface PersonPreferenceDeps {
  aboutMe: Pick<AboutMe, "learn">;
  /** The person this turn acts for, or null. */
  requester(threadId: string, generation: string): string | null;
  personName(person: string): string | undefined;
}

export function createPersonPreference<T extends Turn>(deps: PersonPreferenceDeps) {
  return {
    /** Where `bot`'s turn may save a preference; null when no one person's own words began its work. */
    target(turn: T, bot: { id: string; name: string }): PreferenceTarget | null {
      const person = deps.requester(turn.threadId, turn.generation);
      if (!person) return null;
      const name = deps.personName(person);
      // Their own layer of this bot, which is how About me finds the person it belongs to.
      const layer = layerId(bot.id, memberAudience(person));
      return { ...(name ? { person: name } : {}), save: (text) => {
        // Said again by them, wherever they said it, it may be learned about them again.
        clearForgotten(text, layer);
        return deps.aboutMe.learn({ botId: layer, botName: bot.name }, [text]);
      } };
    },
  };
}

export type PersonPreference<T extends Turn> = ReturnType<typeof createPersonPreference<T>>;
