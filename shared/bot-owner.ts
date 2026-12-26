// A Team Cloud bot's owner: the member it reports to. Its questions, approvals, failures and routine results reach that
// member's inbox. In server mode the owner is a person's key; in local
// mode no bot carries these fields.
import { personEntry } from "./bot-access.ts";

export interface OwnedBot {
  section?: string;
  chiefOfStaff?: boolean;
  createdBy?: string;
  reportsTo?: string;
  /** A Team Cloud member's own DmzBot is theirs, whoever else it might be said to report to. */
  defaultBot?: { person?: string };
}

export const ownerEmail = (email: string): string => personEntry(email);

/** Who the bot reports to: a member's own DmzBot its member, else `reportsTo`, else whoever created it; null for a bot
 * nobody owns, whose asks go to the Admins. */
export function botOwner(bot: Pick<OwnedBot, "createdBy" | "reportsTo" | "defaultBot">): string | null {
  const email = bot.defaultBot?.person?.trim() || bot.reportsTo?.trim() || bot.createdBy?.trim();
  return email ? ownerEmail(email) : null;
}

/** A bot's department, kept apart per owner where bots have owners. */
export function chiefScope(bot: OwnedBot): string {
  const owner = botOwner(bot);
  const section = `section:${bot.section?.trim() || ""}`;
  return owner ? `owner:${owner}|${section}` : section;
}

/** A person as the People list names them: their name, or for an address, the part before the @ as below. */
export function shownPersonName(name: string): string {
  const trimmed = name.trim();
  return trimmed.includes("@") ? nameFromEmail(trimmed) : trimmed;
}

/** A member's name until their profile has one: the address before the @, capitalised. */
export function nameFromEmail(email: string): string {
  const local = email.split("@")[0]?.replace(/[._-]+/g, " ").trim() || email;
  return local.replace(/(^|\s)(\p{L})/gu, (_match, space: string, letter: string) => `${space}${letter.toUpperCase()}`);
}
