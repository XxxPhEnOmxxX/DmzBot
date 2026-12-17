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
