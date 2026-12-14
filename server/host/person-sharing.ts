// Bots shared before server mode named people by key (ADR 0011): as the server starts, each address in a bot's sharing
// becomes its person's key. Security: an address nobody here has is dropped, never kept for whoever takes it later, and
// the log says only how many.
import { accessFromVisibility, isPersonKey, visibilityFromAccess } from "../../shared/bot-access.ts";
import { botOwner } from "../../shared/bot-owner.ts";
import type { BotVisibility } from "../../shared/wire.ts";
import { storedVisibility } from "../bot-visibility.ts";
import type { PeopleDirectory } from "../identity/people-directory.ts";
import type { Store } from "../store.ts";

const isAddress = (entry: string): boolean => !entry.startsWith("@") && !isPersonKey(entry);

export function nameSharingByPerson(store: Pick<Store, "bots" | "groups" | "patchBot" | "patchGroup">, people: Pick<PeopleDirectory, "keyOfEmail">): void {
  const dropped = new Set<string>();
  const byKey = (visibility: BotVisibility): BotVisibility => {
    if (typeof visibility === "string") return visibility;
    const named = visibility.people.flatMap((entry) => {
      if (!isAddress(entry)) return [entry];
      const key = people.keyOfEmail(entry);
      if (key) return [key];
      dropped.add(entry);
      return [];
    });
    return named.length ? { people: [...new Set(named)] } : "admins";
  };
  for (const bot of store.bots) {
    if (bot.visibility === undefined || bot.access !== undefined) continue;
    const access = accessFromVisibility(byKey(storedVisibility(bot.visibility)));
    store.patchBot(bot.id, { access, visibility: visibilityFromAccess(access, botOwner(bot)) });
  }
  for (const group of store.groups) {
    const floor = group.audienceFloor === undefined ? "everyone" : storedVisibility(group.audienceFloor);
    if (typeof floor !== "string" && floor.people.some(isAddress)) store.patchGroup(group.id, { audienceFloor: byKey(floor) });
  }
  if (dropped.size) console.log(`[bot access] ${dropped.size} address(es) without an account here dropped from who may use a bot`);
}
