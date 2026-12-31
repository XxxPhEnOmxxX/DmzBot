// What the rules of the links between agents (server/agent-links/) learn from this server, and the door of reach built
// over it.
import type { Released } from "../../shared/agent-link.ts";
import { isPersonKey } from "../../shared/bot-access.ts";
import { botOwner } from "../../shared/bot-owner.ts";
import { defaultBotPerson } from "../../shared/default-bot.ts";
import { appsReleased, classesReleased, MEMORY_SOURCE, needsAddresses } from "../agent-links/apps.ts";
import { recipientsOf } from "../agent-links/recipients.ts";
import type { LinkFacts } from "../agent-links/policy.ts";
import { createReach, type ReachDeps } from "../agent-links/reach.ts";
import type { AgentLinkStore } from "../identity/agent-links.ts";
import type { OrgSnapshot } from "../identity/org.ts";
import type { PeopleDirectory } from "../identity/people-directory.ts";
import type { BotRecord } from "../store.ts";
import type { PersonalReach } from "./personal-reach.ts";

export interface LinkFactsDeps {
  people: Pick<PeopleDirectory, "byId" | "byKey" | "keyOfEmail" | "canManageBots">;
  bot(botId: string): BotRecord | null | undefined;
  /** Who manages a bot by the organisation's groups (server/identity/manages.ts). */
  manages?: {
    managesBot(personKey: string, bot: { unitId?: string | null; personal: boolean }): boolean;
    managesUnit?(personKey: string, unitId: string): boolean;
    respondsFor?(personKey: string, unitId: string): boolean;
  };
  /** The groups and their people (server/identity/org.ts), read at each call. */
  org?: { read(): Pick<OrgSnapshot, "units" | "people" | "coordinators"> };
  /** Whether this person has this app of their own to release (team-connections `holdsApp`). */
  appHeld?(personKey: string, app: string): boolean;
}

export function linkFacts({ people, bot, manages, org, appHeld }: LinkFactsDeps) {
  const livingUnit = (id: string) => {
    const unit = org?.read().units.get(id);
    return unit && !unit.archived ? unit : null;
  };
  const byId = (id: string) => people.byId(id);
  /** The id of who a bot names by key or by address. */
  const idOf = (ref: string): string | null => {
    const key = isPersonKey(ref) ? ref : people.keyOfEmail(ref);
    return key === null ? null : people.byKey(key)?.id ?? null;
  };
  const managesBots = (id: string): boolean => {
    const person = byId(id);
    return Boolean(person && people.canManageBots(person.key));
  };
  const personalOwner = (botId: string): string | null => {
    const one = bot(botId), ref = one && defaultBotPerson(one);
    return ref ? idOf(ref) : null;
  };
  const botGroup = (botId: string): { id: string; coordinates: boolean } | null => {
    const one = bot(botId), id = (one as { unitId?: string | null } | null | undefined)?.unitId;
    if (!one || one.hidden || defaultBotPerson(one) || !id || !livingUnit(id)) return null;
    return { id, coordinates: org?.read().coordinators.get(id) === botId };
  };
  return {
    keyOfPerson: (id: string): string | null => byId(id)?.key ?? null,
    personActive: (id: string): boolean => byId(id)?.state === "active",
    isAdmin: managesBots,
    personalOwner,
    managesBot(id: string, botId: string): boolean {
      const one = bot(botId);
      if (!one || one.hidden || defaultBotPerson(one)) return false;
      const owner = botOwner(one);
      if (managesBots(id) || (owner !== null && idOf(owner) === id)) return true;
      const person = byId(id);
      return Boolean(person && manages?.managesBot(person.key, { unitId: (one as { unitId?: string | null }).unitId, personal: false }));
    },
    leadsGroup(id: string, groupId: string): boolean {
      const person = byId(id);
      return Boolean(person && manages?.managesUnit?.(person.key, groupId));
    },
    // Security: the responsibility alone, in the group or above; `leadsGroup` also answers to a permission.
    answersFor(id: string, groupId: string): boolean {
      const person = byId(id);
      return Boolean(person && livingUnit(groupId) && manages?.respondsFor?.(person.key, groupId));
    },
    groupLives: (groupId: string): boolean => livingUnit(groupId) !== null,
    // Security: who a group's link lets ask. Only those the group itself lists, members and responsibles: nothing comes
    // down from the groups above or below (as access and the group's room, Q700 and Q853).
    groupsOf(id: string): string[] {
      const snapshot = org?.read();
      if (!snapshot) return [];
      return [...snapshot.people].filter(([groupId, listed]) => listed.has(id) && livingUnit(groupId) !== null).map(([groupId]) => groupId);
    },
    botGroup,
    responsiblesOf(groupId: string): string[] {
      const snapshot = org?.read();
      for (let id: string | null = groupId; snapshot && id !== null; id = snapshot.units.get(id)?.parentId ?? null) {
        if (livingUnit(id) === null) break;
        const active = [...snapshot.people.get(id) ?? []].filter(([person, role]) => role === "responsible" && byId(person)?.state === "active").map(([person]) => person);
        if (active.length) return active;
      }
      return [];
    },
    groupHasCoordinator(groupId: string): boolean {
      const coordinator = org?.read().coordinators.get(groupId);
      return coordinator !== undefined && botGroup(coordinator)?.id === groupId;
    },
    // Apps to read, each one the person's own now, and their memory; the writes of those apps, with the addresses where
    // one goes to somebody. Deleting is not released yet; files are judged when pointed and when copied (agent-links/files.ts).
    holds(id: string, released: Released): boolean {
      const classes = released.classes ?? [], recipients = released.recipients ?? [];
      if (classes.length || recipients.length) {
        const read = recipientsOf(recipients);
        if (!classes.length || classesReleased(released).length !== classes.length || "refused" in read || needsAddresses(released) !== read.addresses.length > 0) return false;
      }
      const sources = (released.sources ?? []).filter((source) => source !== MEMORY_SOURCE), key = byId(id)?.key;
      const apps = appsReleased(released);
      return sources.length === apps.length && apps.every((app) => key !== undefined && appHeld?.(key, app) === true);
    },
  } satisfies LinkFacts & Pick<ReachDeps, "keyOfPerson">;
}

export function createLinkReach(
  personal: PersonalReach,
  deps: LinkFactsDeps & Pick<ReachDeps, "privateTo" | "personBehind" | "mayAsk" | "linkIdOf"> & { store: Pick<AgentLinkStore, "list" | "policy"> },
) {
  const facts = linkFacts(deps);
  return createReach(personal, {
    links: () => deps.store.list(), policy: () => deps.store.policy(), facts,
    keyOfPerson: facts.keyOfPerson, privateTo: deps.privateTo, personBehind: deps.personBehind, mayAsk: deps.mayAsk, linkIdOf: deps.linkIdOf,
  });
}
