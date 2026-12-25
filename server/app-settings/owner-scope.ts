// Whose app_settings call this is, in server mode (2026-12-17-32). The registry writes through the Settings window's own
// routes as the computer itself, which may do anything, so what an owner may change is checked here, at the write: when
// the call is made, and again when its card's Undo is clicked. A turn that is not a person's own request sets no scope.
import { AsyncLocalStorage } from "node:async_hooks";

import { botOwner } from "../../shared/bot-owner.ts";
import { reachesPastTheBot, respondsForBot } from "../bot-responsibility.ts";
import { botFieldsNeedTrust } from "../identity/trust-fields.ts";
import type { PersonBotOrder } from "../host/person-bot-order.ts";
import { ownerBotPatchViolation } from "../request-auth.ts";
import type { BotRecord } from "../store.ts";
import type { RegistryDeps } from "./registry.ts";

/** `person`: who asked. `ownOnly`: they get there by owning the bots, so nothing else is read or written. */
export interface SettingsAs {
  person: string;
  ownOnly: boolean;
  /** They asked in their own private conversation: not a room, a routine or a webhook run for them. */
  asked?: boolean;
}
export const settingsAs = new AsyncLocalStorage<SettingsAs>();

export const NOT_THEIR_BOT = "Only the person a bot belongs to can change it this way.";

export interface PersonOrder {
  list: PersonBotOrder;
  told(person: string, botIds: string[]): void;
}

/** What a person's own name, "about you" and photo are, and how each is saved: by the same functions their own screen uses. */
export interface OwnProfile {
  read(person: string): { name: string; aboutMe: string; avatarUrl: string };
  save(person: string, patch: { name?: string; aboutMe?: string; avatarUrl?: string }): Promise<string | null>;
}

export function asPerson(deps: RegistryDeps, records: () => readonly BotRecord[], order: PersonOrder | null, profiles: OwnProfile | null = null): RegistryDeps {
  /** Their own bot, or one of a group they answer for. */
  const theirs = (person: string, id: string) => records().some((bot) => bot.id === id && (botOwner(bot) === person || respondsForBot(person, bot.id)));
  /** Null to let the write through: the bot is theirs as of now and every field is one an owner sets. */
  const refusal = (id: string, body: Record<string, unknown>): string | null => {
    const as = settingsAs.getStore();
    if (!as?.ownOnly) return null;
    if (!theirs(as.person, id)) return NOT_THEIR_BOT;
    const past = reachesPastTheBot(body) && !records().some((bot) => bot.id === id && botOwner(bot) === as.person);
    const field = ownerBotPatchViolation(body) ?? botFieldsNeedTrust(body) ?? (past ? Object.keys(body)[0]! : null);
    return field ? `Nothing changed: "${field}" takes a permission the owner of a bot doesn't have by owning it.` : null;
  };
  const refused = <A extends unknown[]>(write: (...args: A) => Promise<string | null>) => (...args: A): Promise<string | null> =>
    (settingsAs.getStore()?.ownOnly ? Promise.resolve(NOT_THEIR_BOT) : write(...args));
  return {
    ...deps,
    // Server mode: the profile is the person's own, never the one profile of the server's owner (2026-12-18-07, item 11).
    ...(profiles ? { ownProfile: true as const } : {}),
    cfg: () => {
      const as = settingsAs.getStore();
      return profiles ? { ...deps.cfg(), profile: as ? profiles.read(as.person) : undefined } : deps.cfg();
    },
    bots: () => {
      const as = settingsAs.getStore();
      if (!as) return deps.bots();
      const listed: BotRecord[] = order ? order.list.ordered(as.person, records()) : [...records()];
      return as.ownOnly ? listed.filter((bot) => theirs(as.person, bot.id)) : listed;
    },
    reorderBots: (botIds) => {
      const as = settingsAs.getStore();
      if (!as || !order) return deps.reorderBots(botIds);
      const unknown = botIds.find((id) => (as.ownOnly ? !theirs(as.person, id) : !records().some((bot) => bot.id === id)));
      if (unknown) return Promise.resolve(`No bot has the id ${unknown}. Use list_bots for the ids.`);
      order.told(as.person, order.list.reorder(as.person, records(), botIds).map((bot) => bot.id));
      return Promise.resolve(null);
    },
    patchBot: (id, body) => { const why = refusal(id, body); return why ? Promise.resolve(why) : deps.patchBot(id, body); },
    pinBot: (id, pinned) => { const why = refusal(id, { pinned }); return why ? Promise.resolve(why) : deps.pinBot(id, pinned); },
    call: (route, method, path, body) => {
      const as = settingsAs.getStore();
      const id = route === "skills" && method === "PUT" ? /^\/api\/bots\/([\w-]+)\/skills-library$/.exec(path)?.[1] : undefined;
      return as?.ownOnly && !(id && theirs(as.person, decodeURIComponent(id))) ? Promise.resolve(NOT_THEIR_BOT) : deps.call(route, method, path, body);
    },
    saveConfig: (patch) => {
      const as = settingsAs.getStore(), keys = Object.keys(patch);
      if (!profiles || !as || keys.length !== 1 || keys[0] !== "profile") return refused(deps.saveConfig)(patch);
      const { email: _account, ...own } = patch.profile as { email?: string; name?: string; aboutMe?: string; avatarUrl?: string };
      return profiles.save(as.person, own);
    },
    groupBots: refused(deps.groupBots),
    addEngine: refused(deps.addEngine),
    removeEngine: refused(deps.removeEngine),
    declarations: { ...deps.declarations, save: refused(deps.declarations?.save) },
  };
}
