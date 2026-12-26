// Who a bot is seen by beside its own sharing: the people of its group (unit-access.ts), read at check time, never
// written onto the bot. A department's saved people list gives nothing.
// Security invariant: bots reach each other, and share a room, only with the same audience. The audience that rule
// compares is audienceOf here (the bot's own sharing widened by its group's people), so a group person never reads,
// through a bot they see, the words of a bot they cannot.
import { higherLevel, personEntry, type BotAccessLevel } from "../shared/bot-access.ts";
import { botOwner, type OwnedBot } from "../shared/bot-owner.ts";
import type { BotVisibility } from "../shared/wire.ts";
import { storedVisibility } from "./bot-visibility.ts";
import { unitPeople, type Grouped } from "./unit-access.ts";
import { may, type RequestAuth } from "./request-auth.ts";

export interface DepartmentBot extends Grouped { visibility?: unknown; section?: string }

const address = (email: string | undefined | null): string => personEntry(email ?? "");
/** What the bot's group gives this person: "none", "chat", or "edit". `person` is the key a group's people are known by. */
export function departmentLevel(bot: DepartmentBot, email: string | undefined, person?: string): BotAccessLevel {
  const people = unitPeople(bot), who = address(email);
  return higherLevel((who && people.get(who)) || "none", (person && people.get(person)) || "none");
}

/** Who may open a department's own group, or change its people and brief: whoever manages bots.
 * Security: the routes this guards are client-scoped (request-auth.ts), so this is their only gate. */
export function mayManageDepartment(auth: RequestAuth, _section?: string): boolean {
  return auth.kind === "session" && may(auth, "bots.manage");
}
export const mayOpenDepartmentGroup: (auth: RequestAuth, section: string) => boolean = mayManageDepartment;

/** Whether the bot's group gives it to anyone but whoever looks after it: its shared chats then have readers. */
export function departmentShares(bot: DepartmentBot & OwnedBot): boolean {
  const people = unitPeople(bot);
  if (!people.size) return false;
  const owner = botOwner(bot);
  return [...people.keys()].some((email) => email !== owner);
}

/** Whether the bot also has individually added readers outside its group (excluding whoever looks after it). */
export function departmentHasExtraPeople(bot: DepartmentBot & OwnedBot): boolean {
  const stored = storedVisibility(bot.visibility);
  if (stored === "everyone" || stored === "admins") return false;
  const people = unitPeople(bot);
  const owner = botOwner(bot);
  return stored.people.some((entry) => {
    const email = address(entry);
    return Boolean(email && email !== owner && !people.has(email));
  });
}

/** Who sees the bot: its own sharing, and for a bot not open to everyone its group's people as well. */
export function audienceOf(bot: DepartmentBot): BotVisibility {
  const stored = storedVisibility(bot.visibility);
  if (stored === "everyone") return stored;
  const people = unitPeople(bot);
  if (!people.size) return stored;
  const own = stored === "admins" ? [] : stored.people;
  return { people: [...new Set([...own, ...people.keys()])] };
}

/** The higher of what the bot's sharing gives and what its group gives. */
export function withDepartmentLevel(shared: BotAccessLevel, bot: DepartmentBot, email: string | undefined): BotAccessLevel {
  return higherLevel(shared, departmentLevel(bot, email));
}
