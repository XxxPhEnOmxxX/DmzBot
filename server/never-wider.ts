// What a bot must take so that it can do nothing another could not. Security invariant: a bot a bot makes is never more open
// than its maker nor than the bot it copies, and an administrator's defaults narrow a bot even where they give it nothing.
import { isDeepStrictEqual } from "node:util";

import { approvalModeFor, levelWithin } from "../shared/approval-mode.ts";
import type { CapabilityId } from "../shared/capabilities.ts";
import { CAPABILITY_PROFILES, isCapabilityProfileId } from "../shared/capability-profiles.ts";
import { CONNECTION_IDS, connectionsOf } from "../shared/connections.ts";
import type { ConnectorScopes } from "../shared/connector-scopes.ts";
import type { ToolGroup } from "../shared/tool-groups.ts";
import { helperModelAllowed, type ConnectorToolGrant } from "../shared/wire.ts";
import type { BotRecord } from "./store.ts";
import { NOWHERE, type Limit } from "./stored-limits.ts";
import { bothScopes } from "./team-backup-fields.ts";

/** What a profile turns off, as this server's administrator left it. */
export type ProfileOff = (bot: Pick<BotRecord, "capabilityProfile">) => readonly CapabilityId[];
const asShipped: ProfileOff = ({ capabilityProfile: id }) => (isCapabilityProfileId(id) ? CAPABILITY_PROFILES[id].off : []);

/** The new value of a field, in a list so that "none" can be said; null leaves the bot's own. */
type Narrowed = [unknown] | null;
type Narrow = (bot: Partial<BotRecord>, limit: Partial<BotRecord>, profileOff: ProfileOff) => Narrowed;

const both = <T>(one: readonly T[], other: readonly T[]): T[] => one.filter((item) => other.includes(item));
const offWhenOff = (field: "composio" | "browser" | "memoryUpkeep" | "memoryLearnAboutMe" | "voiceNotes" | "xResearch"): Narrow =>
  (bot, limit) => (limit[field] === false && bot[field] !== false ? [false] : null);
/** What only gives: a new bot has it when it is given it, never because its maker has it. */
const given: Narrow = () => null;

/** What turns off in `limit` that `bot`'s own profile, if it ends up with the same one, does not already. */
function offIn(bot: Partial<BotRecord>, limit: Partial<BotRecord>, profileOff: ProfileOff): CapabilityId[] {
  const byProfile = bot.capabilityProfile && bot.capabilityProfile !== limit.capabilityProfile ? profileOff(limit).filter((one) => !limit.toolsOn?.includes(one)) : [];
  return [...new Set<CapabilityId>([...(limit.toolsOff ?? []), ...byProfile])];
}

const levelOf = (bot: Partial<BotRecord>) => approvalModeFor({ ...bot, approvalGrant: bot.approvalGrant?.threadOnly ? undefined : bot.approvalGrant, threadId: undefined });
/** Custom is never set as a bot is made. */
const levelFrom = (limit: Partial<BotRecord>) => { const level = levelOf(limit); return level === "custom" ? "ask" as const : level; };

function toolsWithin(bot: Record<string, ConnectorToolGrant>, limit: Record<string, ConnectorToolGrant>): Record<string, ConnectorToolGrant> {
  return Object.fromEntries(Object.entries(bot).flatMap(([app, grant]) => {
    const most = Object.hasOwn(limit, app) ? limit[app]! : null;
    if (!most) return [];
    if (most.tools === "*") return [[app, grant]];
    return [[app, grant.tools === "*" ? structuredClone(most) : { ...grant, tools: both(grant.tools, most.tools) }]];
  }));
}

function scopesWithin(bot: ConnectorScopes | undefined, limit: ConnectorScopes, tools: Record<string, unknown> | undefined): ConnectorScopes {
  const apps: ConnectorScopes["apps"] = {}, accounts: Record<string, string[]> = {};
  for (const [app, level] of Object.entries(limit.apps)) {
    // An app the levels turn on is given its tools back, so one that lost them goes from here too.
    if ((bot && !Object.hasOwn(bot.apps, app)) || (tools && !Object.hasOwn(tools, app))) continue;
    const own = bot?.accounts?.[app], most = limit.accounts?.[app], left = own && most ? both(own, most) : own ?? most;
    if (left && !left.length) continue;
    apps[app] = level === "read" || bot?.apps[app] === "read" ? "read" : "write";
    if (left) accounts[app] = [...left];
  }
  return { apps, ...(Object.keys(accounts).length ? { accounts } : {}) };
}

const connectorTools: Narrow = (bot, limit) =>
  (!limit.connectorTools ? null : [bot.connectorTools ? toolsWithin(bot.connectorTools, limit.connectorTools) : structuredClone(limit.connectorTools)]);

/** Every limit of a bot. A new one does not compile until it says here how a bot is kept within it. */
const NARROW = {
  approvalMode: (bot, limit) => (levelWithin(levelOf(bot), levelFrom(limit)) ? null : [levelFrom(limit)]),
  autoApprove: (bot, limit) => (levelWithin(levelOf(bot), levelFrom(limit)) ? null : [levelFrom(limit) === "auto"]),
  approvalGrant: given,
  toolScope: (bot, limit) => (limit.toolScope ? [bothScopes(bot.toolScope, limit.toolScope)] : null),
  capabilityProfile: (bot, limit) => (limit.capabilityProfile && !bot.capabilityProfile ? [limit.capabilityProfile] : null),
  toolsOff: (bot, limit, profileOff) => {
    const off = offIn(bot, limit, profileOff).filter((one): one is ToolGroup => one !== "memory" && !bot.toolsOff?.includes(one as ToolGroup));
    return off.length ? [[...(bot.toolsOff ?? []), ...off]] : null;
  },
  toolsOn: (bot, limit, profileOff) => {
    const shared = limit.capabilityProfile && (!bot.capabilityProfile || bot.capabilityProfile === limit.capabilityProfile);
    // One that takes the profile takes its exceptions; one that has it already keeps those both have.
    const on = !shared ? bot.toolsOn : bot.capabilityProfile ? both(bot.toolsOn ?? [], limit.toolsOn ?? []) : limit.toolsOn;
    const off = offIn(bot, limit, profileOff), kept = on?.filter((one) => !off.includes(one));
    if (!kept?.length) return bot.toolsOn?.length ? [undefined] : null;
    return [kept];
  },
  connections: (bot, limit) => {
    const own = connectionsOf(bot), left = both(own, connectionsOf(limit));
    return left.length < own.length ? [left] : null;
  },
  composio: offWhenOff("composio"), connectorTools,
  connectorScopes: (bot, limit, profileOff) => {
    const tools = (connectorTools(bot, limit, profileOff)?.[0] ?? bot.connectorTools) as Record<string, unknown> | undefined;
    if (limit.connectorScopes) return [scopesWithin(bot.connectorScopes, limit.connectorScopes, tools)];
    return bot.connectorScopes && limit.connectorTools ? [scopesWithin(undefined, bot.connectorScopes, tools)] : null;
  },
  mcpServers: (bot, limit) => (!limit.mcpServers ? null : [bot.mcpServers ? both(bot.mcpServers, limit.mcpServers) : [...limit.mcpServers]]),
  outbound: (bot, limit) => (limit.outbound && limit.outbound.policy !== "allow" && bot.outbound?.policy !== "ask" ? [{ policy: "ask" }] : null),
  networkAllow: (bot, limit) => {
    if (!limit.networkAllow?.length) return null;
    if (!bot.networkAllow?.length) return [[...limit.networkAllow]];
    const left = both(bot.networkAllow, limit.networkAllow);
    return [left.length ? left : [NOWHERE]];
  },
  phoneApps: (bot, limit) => (!limit.phoneApps ? null
    : [Object.fromEntries(Object.entries(limit.phoneApps).flatMap(([app, most]) => {
      const own = bot.phoneApps ? bot.phoneApps[app as keyof typeof bot.phoneApps] : most;
      return own ? [[app, own === "read" ? own : most]] : [];
    }))]),
  browser: offWhenOff("browser"),
  browserProfile: (bot, limit) => (limit.browserProfile === "guest" && bot.browserProfile !== "guest" ? ["guest"] : null),
  helperModel: (bot, limit) => (!helperModelAllowed(limit) && helperModelAllowed(bot) ? [false] : null),
  memoryEnabled: (bot, limit, profileOff) => ((limit.memoryEnabled === false || offIn(bot, limit, profileOff).includes("memory")) && bot.memoryEnabled !== false ? [false] : null),
  memoryUpkeep: offWhenOff("memoryUpkeep"), memoryLearnAboutMe: offWhenOff("memoryLearnAboutMe"),
  voiceNotes: offWhenOff("voiceNotes"), xResearch: offWhenOff("xResearch"),
  teamFilesEdit: (bot, limit) => (bot.teamFilesEdit && !limit.teamFilesEdit ? [undefined] : null),
  // Automatic and the cloud reach a computer; a place on this machine is its browser alone (surface.ts).
  computer: (bot, limit) => {
    if (limit.computer === "off") return bot.computer === "off" ? null : ["off"];
    const browserOnly = limit.computer === "browser" || limit.computer === "vm" || limit.computer === "local";
    return browserOnly && (bot.computer === undefined || bot.computer === "cloud") ? ["browser"] : null;
  },
  cloudBackend: given, autoStartVps: given, vpsAlias: given, localVm: given, cwd: given,
  // Who made it was held to that floor, so what they make is too, on top of any of its own.
  managerLimits: (bot, limit, profileOff) => (limit.managerLimits
    ? [{ ...bot.managerLimits, ...(bot.managerLimits ? neverWiderThan(bot.managerLimits, limit.managerLimits, profileOff) : structuredClone(limit.managerLimits)) }] : null),
  alwaysAllow: (bot, limit) => (bot.alwaysAllow?.some((tool) => !limit.alwaysAllow?.includes(tool)) ? [both(bot.alwaysAllow, limit.alwaysAllow ?? [])] : null),
} satisfies Record<Limit, Narrow>;

/** What `bot` takes to do nothing `limit` may not, on top of the limits of its own. Never what would open it. */
export function neverWiderThan(bot: Partial<BotRecord>, limit: Partial<BotRecord>, profileOff: ProfileOff = asShipped): Partial<BotRecord> {
  return Object.fromEntries(Object.entries(NARROW).flatMap(([field, narrow]) => {
    const narrowed = (narrow as Narrow)(bot, limit, profileOff);
    return narrowed ? [[field, narrowed[0]]] : [];
  }));
}

/** What someone may ask of a bot they make without holding the permission to set it, as long as it only takes away. */
export const ASKED_CLOSED = ["approvalMode", "toolScope", "composio", "connectorTools", "connectorScopes", "mcpServers", "computer", "browserProfile"] as const satisfies readonly Limit[];

/** The fields of `asked` that leave a new bot no more open than `limit` does: the maker's to say, whatever they may change later. */
export function onlyNarrows(asked: Record<string, unknown>, limit: Partial<BotRecord>): Set<string> {
  return new Set(ASKED_CLOSED.filter((field) => {
    const value = asked[field];
    if (value === null || value === undefined) return false;
    // A machine or a browser profile named is one given, whoever's default it is.
    if (field === "computer") return value === "off";
    if (field === "browserProfile") return value === "guest";
    // Always on top of what the default denies.
    if (field === "toolScope") return true;
    const held = neverWiderThan({ [field]: value }, limit);
    return !Object.hasOwn(held, field) || isDeepStrictEqual(held[field], value);
  }));
}

/** An administrator's saved choices for new bots, as limits: null there is "not chosen". They are no bot, so they are not
 * read as one with nothing connected. */
export const limitsOfDefaults = (profile: Readonly<Record<string, unknown>> | undefined): Partial<BotRecord> =>
  ({ connections: [...CONNECTION_IDS], ...Object.fromEntries(Object.entries(profile ?? {}).filter(([, value]) => value !== null && value !== undefined)) });
