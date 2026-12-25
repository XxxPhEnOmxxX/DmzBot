// What the rules of the links between agents (server/agent-links/) learn from this server, and the door of reach built
// over it. Groups arrive with 2026-12-13-11, and what a link releases with the doors of 2026-12-13-13.
import type { Released } from "../../shared/agent-link.ts";
import { isPersonKey } from "../../shared/bot-access.ts";
import { botOwner } from "../../shared/bot-owner.ts";
import { defaultBotPerson } from "../../shared/default-bot.ts";
import { appsReleased } from "../agent-links/apps.ts";
import type { LinkFacts } from "../agent-links/policy.ts";
import { createReach, type ReachDeps } from "../agent-links/reach.ts";
import type { AgentLinkStore } from "../identity/agent-links.ts";
import type { PeopleDirectory } from "../identity/people-directory.ts";
import type { BotRecord } from "../store.ts";
import type { PersonalReach } from "./personal-reach.ts";

export interface LinkFactsDeps {
  people: Pick<PeopleDirectory, "everyone" | "canManageBots">;
  bot(botId: string): BotRecord | null | undefined;
  /** Who manages a bot by the organisation's groups (server/identity/manages.ts). */
  manages?: { managesBot(personKey: string, bot: { unitId?: string | null; personal: boolean }): boolean };
  /** Whether this person has this app of their own to release (team-connections `holdsApp`). */
  appHeld?(personKey: string, app: string): boolean;
}

export function linkFacts({ people, bot, manages, appHeld }: LinkFactsDeps) {
  const byId = (id: string) => people.everyone().find((person) => person.id === id);
  /** The id of who a bot names by key or by address. */
  const idOf = (ref: string): string | null => {
    const address = ref.trim().toLowerCase();
    return people.everyone().find((person) => (isPersonKey(ref) ? person.key === ref : person.email === address))?.id ?? null;
  };
  const managesBots = (id: string): boolean => {
    const person = byId(id);
    return Boolean(person && people.canManageBots(person.key));
  };
  const personalOwner = (botId: string): string | null => {
    const one = bot(botId), ref = one && defaultBotPerson(one);
    return ref ? idOf(ref) : null;
  };
  return {
    keyOfPerson: (id: string): string | null => byId(id)?.key ?? null,
    personActive: (id: string): boolean => byId(id)?.state === "active",
    isAdmin: managesBots,
    managesExternals: managesBots,
    personalOwner,
    managesBot(id: string, botId: string): boolean {
      const one = bot(botId);
      if (!one || one.hidden || defaultBotPerson(one)) return false;
      const owner = botOwner(one);
      if (managesBots(id) || (owner !== null && idOf(owner) === id)) return true;
      const person = byId(id);
      return Boolean(person && manages?.managesBot(person.key, { unitId: (one as { unitId?: string | null }).unitId, personal: false }));
    },
    leadsGroup: (_person: string, _group: string) => false,
    groupHasCoordinator: (_group: string) => false,
    // Apps to read, each one the person's own now; classes and files are not released yet.
    holds(id: string, released: Released): boolean {
      if (released.classes?.length || released.files) return false;
      const sources = released.sources ?? [], key = byId(id)?.key;
      const apps = appsReleased(released);
      return sources.length === apps.length && apps.every((app) => key !== undefined && appHeld?.(key, app) === true);
    },
  } satisfies LinkFacts & Pick<ReachDeps, "keyOfPerson">;
}

export function createLinkReach(
  personal: PersonalReach,
  deps: LinkFactsDeps & Pick<ReachDeps, "privateTo" | "personBehind" | "linkIdOf"> & { store: Pick<AgentLinkStore, "list" | "policy"> },
) {
  const facts = linkFacts(deps);
  return createReach(personal, {
    links: () => deps.store.list(), policy: () => deps.store.policy(), facts,
    keyOfPerson: facts.keyOfPerson, privateTo: deps.privateTo, personBehind: deps.personBehind, linkIdOf: deps.linkIdOf,
  });
}
