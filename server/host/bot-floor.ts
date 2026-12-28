// Who a change to a bot's limits comes from, what it leaves of the floor who manages the bot put under them
// (manager-limits.ts), and whether they may turn its apps and MCP servers on. Every way a person changes those limits asks here: the bot's route, a request in a conversation
// (app-settings/owner-scope.ts) and the Studio.
import { botOwner } from "../../shared/bot-owner.ts";
import { settingsAs } from "../app-settings/owner-scope.ts";
import { floorAfter, pastFloor, widensConnections } from "../manager-limits.ts";
import type { ProfileOff } from "../never-wider.ts";
import { personKey } from "../person-key.ts";
import { may, type RequestAuth } from "../request-auth.ts";
import { respondsForBot } from "../bot-responsibility.ts";
import type { PeopleDirectory } from "../identity/people-directory.ts";
import type { BotRecord } from "../store.ts";

export interface BotFloorDeps {
  people: Pick<PeopleDirectory, "permissionsOf">;
  profileOff: ProfileOff;
}

/** The one bot whose apps and MCP servers its person turns on again without managing connections (the user, 2026-12-28):
 * their own DmzBot. The administrator's default stays its floor. */
export const ownDmzBot = (bot: Pick<BotRecord, "defaultBot" | "createdBy" | "reportsTo">, person: string | null): boolean =>
  person !== null && Boolean(bot.defaultBot?.person) && botOwner(bot) === person;

/** `past`: the field that goes past the floor. `connections`: the one that takes managing connections. Otherwise `patch`,
 * with the floor as the change leaves it. `back` is a change put back by who made it, just now: held to the floor alone. */
export function heldToFloor({ people, profileOff }: BotFloorDeps, auth: RequestAuth, bot: BotRecord, patch: Partial<BotRecord>, { back = false } = {}): { past: string } | { connections: string } | { patch: Partial<BotRecord> } {
  // A request in a conversation is saved as the computer itself: whose it is, is who asked.
  const as = settingsAs.getStore(), person = as?.person ?? (auth.kind === "session" ? personKey(auth.session) : null);
  const everyBot = as ? people.permissionsOf(as.person)?.has("bots.manage") === true : may(auth, "bots.manage");
  const theirs = person !== null && botOwner(bot) === person;
  const manages = everyBot || (!theirs && (respondsForBot(person ?? undefined, bot.id) || as?.ownOnly === false));
  const past = manages ? null : pastFloor(bot, patch, profileOff);
  if (past) return { past };
  // Security: editing a bot closes what it reaches, and only who manages connections opens it (2026-12-28-04, d).
  const connects = as ? people.permissionsOf(as.person)?.has("connectors.manage") === true : may(auth, "connectors.manage");
  const connections = back || connects || ownDmzBot(bot, person) ? null : widensConnections(bot, patch);
  if (connections) return { connections };
  if (!manages) return { patch };
  const managerLimits = floorAfter(bot, { ...bot, ...patch }, profileOff, !theirs);
  return { patch: managerLimits || bot.managerLimits ? { ...patch, managerLimits } : patch };
}
