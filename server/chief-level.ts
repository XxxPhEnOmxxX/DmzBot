import { isPersonKey } from "../shared/bot-access.ts";
import type { DefaultBotFields } from "../shared/default-bot.ts";

export type TeamRoleOf = (email: string) => "owner" | "admin" | "member" | null;

// Security invariant: a Team Cloud member's DmzBot never holds more than its member. Until the server says how to read
// members' roles, and whenever it cannot find one, a member's DmzBot holds no Chief powers.
let roleOf: TeamRoleOf = () => null;

export function readTeamRolesWith(resolver: TeamRoleOf): void {
  roleOf = resolver;
}

export type PersonManagesBots = (person: string) => boolean;

// Security invariant: in server mode a person's DmzBot holds a Chief's powers only while its person is active and
// manages bots right now. The resolver reads the directory on every question; nothing is kept between them.
let personManages: PersonManagesBots | null = null;

export function readPersonChiefWith(resolver: PersonManagesBots | null): void {
  personManages = resolver;
}

/** A Chief of Staff's powers: creating, configuring and deleting bots, rooms and routines through its tools, retrying a
 * teammate's thread, and its approval level passing down to the work it hands out. The Chief holds them, and so does the
 * person's DmzBot (on a Team Cloud only when its member is an Owner or Admin). Being the Chief (the brief, incidents,
 * who answers a room) stays with `chiefOfStaff`. */
export function chiefLevel(bot: ({ chiefOfStaff?: boolean } & DefaultBotFields) | null | undefined): boolean {
  if (!bot) return false;
  if (bot.chiefOfStaff === true) return true;
  if (!bot.defaultBot) return false;
  if (personManages) {
    const key = bot.defaultBot.person?.trim() ?? "";
    return isPersonKey(key) && personManages(key);
  }
  const person = bot.defaultBot.person?.trim().toLowerCase();
  if (!person) return true;
  const role = roleOf(person);
  return role === "owner" || role === "admin";
}

type RoleBot = ({ chiefOfStaff?: boolean } & DefaultBotFields) | null | undefined;

/** The only bot shown the notification tools: the person's DmzBot. In server mode that takes no Chief's powers, because
 * the tools read only that person's own list (dmzbot-notifications.ts). */
export function holdsDmzBotTools<T extends NonNullable<RoleBot>>(bot: T | null | undefined): bot is T {
  if (!bot?.defaultBot) return false;
  return personManages ? isPersonKey(bot.defaultBot.person?.trim() ?? "") : chiefLevel(bot);
}

/** The role switches a bot's agents tools are listed under: the Chief-only tools, and DmzBot's notification pair. */
export function roleToolEnv(bot: RoleBot): { DMZ_CHIEF_OF_STAFF: "1" | "0"; DMZ_CHIEF: "1" | "0" } {
  return { DMZ_CHIEF_OF_STAFF: chiefLevel(bot) ? "1" : "0", DMZ_CHIEF: holdsDmzBotTools(bot) ? "1" : "0" };
}
