// Whose conversation an engine would be started ahead for (engine-prestart.ts). On a server a launch carries its
// conversation's audience: that person's folder, memory, bearers and sign-ins.
import type { BotAccessLevel } from "../../shared/bot-access.ts";

export interface PrestartPersonDeps {
  perPerson: boolean;
  audienceOf(threadId: string): string;
  /** The person the conversation is private to; null when it is nobody's own. */
  privateTo(threadId: string): string | null;
  active(person: string): boolean;
  /** Whether the person's own apps would serve a turn of theirs on this bot now: the host's own answer for a turn
   * (team-connections-host.ts ownAppsServe), so an engine started ahead with them never outlives what the turn would use. */
  ownApps?(person: string, botId: string): boolean;
  /** Whether that person reads the conversation now, and what they may do with the bot. */
  view(person: string): { thread(threadId: string): boolean; level(botId: string): BotAccessLevel | "none" };
}

/** Security invariant: a launch is reused only between conversations of one audience, and nothing starts for a person who
 * could not send there now. Returns what a launch's shape adds (nothing in local mode), or null to start nothing. */
export function createPrestartPerson(deps: PrestartPersonDeps) {
  return (botId: string, threadId: string): string[] | null => {
    if (!deps.perPerson) return [];
    const person = deps.privateTo(threadId);
    if (person !== null) {
      const view = deps.view(person), level = view.level(botId);
      if (!deps.active(person) || !view.thread(threadId) || level === "none" || level === "view") return null;
    }
    return [deps.audienceOf(threadId), ...(person !== null && deps.ownApps ? [deps.ownApps(person, botId) ? "own-apps" : "no-own-apps"] : [])];
  };
}
