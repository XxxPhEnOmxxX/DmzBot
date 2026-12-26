// The one answer to "which bot is proactive here": it owns the "Keep an eye on my day" routine, the brief and the
// suggestion to add a helper-model key. That is the place's DmzBot, shown in the sidebar or not; else the main Chief of
// Staff; else the server owner's own DmzBot. Every such decision goes through this function.
import { defaultBotPerson } from "../../shared/default-bot.ts";
import { sectionKey, type BotRecord, type Store } from "../store.ts";

/** The Chief of the whole workspace, or the first Chief there is. */
export function mainChief(store: Pick<Store, "bots">): BotRecord | null {
  const chiefs = store.bots.filter((bot) => bot.chiefOfStaff && !bot.hidden);
  return chiefs.find((bot) => sectionKey(bot.section) === "") ?? chiefs[0] ?? null;
}

let serverOwner: () => string | undefined = () => undefined;

/** The person who owns the server, where there is one (identity.db). */
export const serverOwnerPerson = (): string | undefined => serverOwner();

/** How this file learns who owns the server, asked every time (identity.db). */
export function readServerOwnerWith(resolver: (() => string | undefined) | null): void {
  serverOwner = resolver ?? (() => undefined);
}

/** Security invariant: of the persons' DmzBots only the server owner's, and only with no one else to do it: another
 * member's would read the inbox of the place it shares. */
export function proactiveOwner(store: Pick<Store, "bots">): BotRecord | null {
  const owner = serverOwner();
  return store.bots.find((bot) => bot.defaultBot && !defaultBotPerson(bot) && !bot.hidden) ?? mainChief(store)
    ?? (owner ? store.bots.find((bot) => bot.defaultBot && defaultBotPerson(bot) === owner && !bot.hidden) ?? null : null);
}
