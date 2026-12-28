// Who a change to a bot's limits comes from, and what it leaves of the floor who manages the bot put under them
// (manager-limits.ts). Every way a person changes those limits asks here: the bot's route, a request in a conversation
// (app-settings/owner-scope.ts) and the Studio.
import { botOwner } from "../../shared/bot-owner.ts";
import { settingsAs } from "../app-settings/owner-scope.ts";
import { floorAfter, pastFloor } from "../manager-limits.ts";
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

/** `past`: the field that goes past the floor. Otherwise `patch`, with the floor as the change leaves it. */
export function heldToFloor({ people, profileOff }: BotFloorDeps, auth: RequestAuth, bot: BotRecord, patch: Partial<BotRecord>): { past: string } | { patch: Partial<BotRecord> } {
  // A request in a conversation is saved as the computer itself: whose it is, is who asked.
  const as = settingsAs.getStore(), person = as?.person ?? (auth.kind === "session" ? personKey(auth.session) : null);
  const everyBot = as ? people.permissionsOf(as.person)?.has("bots.manage") === true : may(auth, "bots.manage");
  const theirs = person !== null && botOwner(bot) === person;
  const manages = everyBot || (!theirs && (respondsForBot(person ?? undefined, bot.id) || as?.ownOnly === false));
  if (!manages) {
    const past = pastFloor(bot, patch, profileOff);
    return past ? { past } : { patch };
  }
  const managerLimits = floorAfter(bot, { ...bot, ...patch }, profileOff, !theirs);
  return { patch: managerLimits || bot.managerLimits ? { ...patch, managerLimits } : patch };
}
