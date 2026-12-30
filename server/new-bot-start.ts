// What a bot starts with for who makes it (2026-12-28-04): the limits the creation holds it to, and the same told before it
// is made (GET /api/new-bot).
import type { BotModel } from "../shared/bot-models.ts";
import type { UnitDefaults } from "../shared/org.ts";
import { appResource, mcpResource, type ResourceKey } from "../shared/resource-grants.ts";
import { modelResources, resourcesLacked, type ResourceReach } from "./bot-models.ts";
import { connectAllowed, type Connecting } from "./host/may-connect.ts";
import { mergeBotCreationDefaults } from "./bot-creation-defaults.ts";
import { CONNECTION_LIMITS } from "./manager-limits.ts";
import { mcpServerServes } from "./mcp-registry.ts";
import { ASKED_CLOSED, limitsOfDefaults, neverWiderThan, type ProfileOff } from "./never-wider.ts";
import type { NewBotDefaults } from "./new-bot-defaults.ts";
import { may, type RequestAuth } from "./request-auth.ts";
import { createResourceRelease, type ResourceReleaseDeps } from "./resource-release.ts";
import { appChoice, type AppChoice } from "./routes/resource-grants.ts";
import type { BotRecord } from "./store.ts";
import { unitLine } from "./unit-grants.ts";

export interface NewBotStart {
  /** What the administrator's default, and the group's, take away. */
  limits: Partial<BotRecord>;
  /** The part of it this person cannot set aside; null when they can set aside all of it. */
  held: Partial<BotRecord> | null;
  /** The settings they may ask to be more closed than that, never more open. */
  closedOnly: ReadonlyArray<(typeof ASKED_CLOSED)[number]>;
}

export function newBotStart(auth: RequestAuth, saved: NewBotDefaults | undefined, group: UnitDefaults | undefined): NewBotStart {
  const limits = limitsOfDefaults(mergeBotCreationDefaults(saved, group)?.profile);
  if (!may(auth, "bots.manage")) return { limits, held: limits, closedOnly: ASKED_CLOSED };
  if (may(auth, "connectors.manage")) return { limits, held: null, closedOnly: [] };
  // Security: they could not turn these on afterwards (host/bot-floor.ts), so setting the default aside does not either.
  const reached = Object.fromEntries(CONNECTION_LIMITS.flatMap((field) => (limits[field] === undefined ? [] : [[field, limits[field]]])));
  return { limits, held: { connections: limits.connections, ...reached }, closedOnly: CONNECTION_LIMITS };
}

/** The company's apps and servers, as the release of each stands. */
export interface NewBotCompany {
  resources: ResourceReleaseDeps;
  appAccounts(): Promise<Readonly<Record<string, readonly { id: string; alias?: string }[]>>>;
  units(): Parameters<typeof unitLine>[0];
}

export interface NewBotAnswer {
  limits: Partial<BotRecord>;
  closedOnly: readonly string[];
  apps: ({ slug: string; released: boolean } & AppChoice)[];
  mcp: { name: string; enabled: boolean; on: boolean; released: boolean }[];
  /** The apps each person connects for themselves, by name: a first list of the bot's apps takes away what it leaves out. */
  personApps: readonly string[];
  /** What it would run on, which decides the levels it can be given. */
  engine?: string;
  /** Asked with a model: what it would be born connected to, and what it would be missing. */
  born?: ReturnType<typeof newBotBorn>;
}

/** Security: who does not manage connections is named only what a bot made there would be given, and never a server another
 * bot keeps for itself. What the default gives (words, folder, commands always allowed) is not told: it is an admin's. */
export async function newBotAnswer(auth: RequestAuth, start: NewBotStart, group: UnitDefaults | undefined, unitId: string | undefined, company: NewBotCompany, profileOff: ProfileOff, engine?: string, asked?: { model: BotModel; who: Connecting; draft: BotRecord }): Promise<NewBotAnswer> {
  const { autoApprove: _twin, ...limits } = neverWiderThan({}, { ...start.limits, ...(group?.capabilityProfile ? { capabilityProfile: group.capabilityProfile } : {}) }, profileOff);
  const release = createResourceRelease(company.resources), line = new Set(unitLine(company.units(), unitId)), all = may(auth, "connectors.manage");
  const released = (resource: ResourceKey) => { const state = release.state(resource); return state.all || Boolean(state.groups?.some((id) => line.has(id))); };
  // A connector that cannot be read right now leaves the rest standing.
  const slugs = await release.companyApps().catch(() => [] as string[]);
  const apps = slugs.map((slug) => ({ slug, released: released(appResource(slug)) })).filter((one) => all || one.released);
  const connected = apps.length ? await company.appAccounts().catch(() => ({} as Record<string, never[]>)) : {};
  return {
    limits, closedOnly: start.closedOnly,
    apps: apps.map((one) => ({ ...one, ...appChoice(limits, one.slug, connected[one.slug] ?? []) })),
    mcp: release.servers().filter(({ server }) => mcpServerServes(server, undefined)).map(({ name, server }) => ({
      name, enabled: server.enabled, on: server.enabled && (!limits.mcpServers || limits.mcpServers.includes(name)), released: released(mcpResource(name)),
    })).filter((one) => all || one.released),
    personApps: company.resources.personApps(), ...(engine ? { engine } : {}),
    ...(asked ? { born: newBotBorn(asked.model, asked.who, asked.draft, { granted: released, personApps: company.resources.personApps }, profileOff) } : {}),
  };
}

/** What a bot made from `model` would be born with, and what it would be missing: the creation's own rule, asked of a bot
 * that is not there yet. `granted`: whether a resource already reaches a bot made there. */
export function newBotBorn(model: BotModel, who: Connecting, draft: BotRecord, reach: { granted(resource: ResourceKey): boolean; personApps: ResourceReach["personApps"] }, profileOff: ProfileOff) {
  const { connected, missing } = connectAllowed(who, draft, model.connections, profileOff);
  const lacked = resourcesLacked(modelResources(model), draft.id, who.person ?? undefined, { granted: (_bot, resource) => reach.granted(resource), personApps: reach.personApps, ownAppsServe: () => true });
  return { connected, missing: [...missing, ...lacked] };
}
