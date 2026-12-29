import { coordinatesGroup } from "./unit-access.ts";
import { isPersonKey } from "../shared/bot-access.ts";
import { botOwner } from "../shared/bot-owner.ts";
import type { DefaultBotFields } from "../shared/default-bot.ts";

export type TeamRoleOf = (email: string) => "owner" | "admin" | "member" | null;

// Security invariant: a Team Cloud member's DmzBot never holds more than its member. Until the server says how to read
// members' roles, and whenever it cannot find one, a member's DmzBot holds no lead powers.
let roleOf: TeamRoleOf = () => null;

export function readTeamRolesWith(resolver: TeamRoleOf): void {
  roleOf = resolver;
}

export type PersonManagesBots = (person: string) => boolean;

// Security invariant: in server mode a person's DmzBot holds a lead's powers only while its person is active and
// manages bots right now. The resolver reads the directory on every question; nothing is kept between them.
let personManages: PersonManagesBots | null = null;

export function readPersonPowersWith(resolver: PersonManagesBots | null): void {
  personManages = resolver;
}

// Security invariant: managing groups gives no lead's power. It only decides which bot is shown the group tools; every
// change is asked of the structure again, for the person the turn acts for.
let personOrg: PersonManagesBots | null = null;

export function readPersonOrgWith(resolver: PersonManagesBots | null): void {
  personOrg = resolver;
}

/** Whether this bot's person manages a group or holds `org.manage`. */
export function orgLevel(bot: ({ createdBy?: string; reportsTo?: string } & DefaultBotFields) | null | undefined): boolean {
  if (!bot?.defaultBot || !personOrg) return false;
  const owner = botOwner(bot);
  return owner !== null && isPersonKey(owner) && personOrg(owner);
}

/** A lead's powers: creating, configuring and deleting bots, rooms and routines through its tools, retrying a teammate's
 * thread, and its approval level passing down to the work it hands out. Only the person's DmzBot holds them (on a Team
 * Cloud only when its member is an Owner or Admin). */
export function teamPowers(bot: DefaultBotFields | null | undefined): boolean {
  if (!bot?.defaultBot) return false;
  if (personManages) {
    const key = bot.defaultBot.person?.trim() ?? "";
    return isPersonKey(key) && personManages(key);
  }
  const person = bot.defaultBot.person?.trim().toLowerCase();
  if (!person) return true;
  const role = roleOf(person);
  return role === "owner" || role === "admin";
}

type RoleBot = ({ id?: string; unitId?: string; hidden?: boolean } & DefaultBotFields) | null | undefined;

/** The only bot shown the notification tools: the person's DmzBot. In server mode that takes no lead's powers, because
 * the tools read only that person's own list (dmzbot-notifications.ts). */
export function holdsDmzBotTools<T extends NonNullable<RoleBot>>(bot: T | null | undefined): bot is T {
  if (!bot?.defaultBot) return false;
  return personManages ? isPersonKey(bot.defaultBot.person?.trim() ?? "") : teamPowers(bot);
}

/** The role switches a bot's agents tools are listed under: the lead-only tools, DmzBot's notification pair, and in server mode the
 * structure's tool, for each person's main bot (P3 of 2026-12-27-91): what it may do is asked of the person on each call. */
export function roleToolEnv(bot: RoleBot): { DMZ_TEAM_TOOLS: "1" | "0"; DMZ_DMZBOT_TOOLS: "1" | "0"; DMZ_ORG?: "1"; DMZ_STUDIO?: "1"; DMZ_COORDINATOR?: "1" } {
  // A group's coordinator holds the same tools over its branch (ADR 0033); told apart, for the set it is shown.
  const coordinator = Boolean(bot) && !teamPowers(bot) && coordinatesGroup(bot!);
  return { DMZ_TEAM_TOOLS: teamPowers(bot) || coordinator ? "1" : "0", DMZ_DMZBOT_TOOLS: holdsDmzBotTools(bot) ? "1" : "0",
    ...(orgLevel(bot) ? { DMZ_ORG: "1" as const } : {}), ...(personManages && holdsDmzBotTools(bot) ? { DMZ_STUDIO: "1" as const } : {}), ...(coordinator ? { DMZ_COORDINATOR: "1" as const } : {}) };
}
