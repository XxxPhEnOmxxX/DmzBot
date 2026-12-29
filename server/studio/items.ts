// What each bot has, and what is released to the groups and to the company, with where it came from (2026-12-27-85).
// Security invariant: a bot's items go to whom its settings routes answer (its owner, who manages bots, who answers for
// its group), a release to who manages connectors, a computer to who may see computers; and only a name, a state and an
// origin go out: never an address, a command or a text.
import { botOwner } from "../../shared/bot-owner.ts";
import { appResource, botTarget, groupTarget, mcpResource, type ResourceKey } from "../../shared/resource-grants.ts";
import { nodeId, STUDIO_ROOT, studioItemId, type StudioAction, type StudioItem, type StudioMeaning, type StudioOrigin } from "../../shared/studio.ts";
import type { ResourceGrants } from "../identity/resource-grants.ts";
import { MEMORY_INDEX, type MemoryOverview } from "../memory-store.ts";
import { ownDmzBot } from "../host/bot-floor.ts";
import { may, type RequestAuth } from "../request-auth.ts";
import type { ResourceRelease } from "../resource-release.ts";
import { refusedSkills, type shownSkills } from "../routes/bot-skills.ts";
import { botResources } from "../routes/resource-grants.ts";
import type { LibraryGrant } from "../skill-library.ts";
import type { SkillNames } from "../skills-owner-view.ts";
import type { BotRecord } from "../store.ts";
import type { TeamComputerRecord } from "../team-computers.ts";
import type { ProfileOff } from "../never-wider.ts";
import { connectionsOf } from "../../shared/connections.ts";
import { stillOff } from "./connection-operations.ts";
import { action, type StudioViewer } from "./structure.ts";

export interface ItemsDeps {
  bots(): readonly BotRecord[];
  servers: ResourceRelease["servers"];
  /** The apps the company connected; null when they can't be read. */
  apps: readonly string[] | null;
  appReleased(botId: string, slug: string, granted: ResourceGrants["granted"]): boolean;
  grants: Pick<ResourceGrants, "list" | "atOnce">;
  profileOff: ProfileOff;
  /** The bot's group and those above it. */
  lineOf(botId: string): readonly string[];
  /** The groups that are not archived. */
  units(): ReadonlyArray<{ id: string; name: string }>;
  /** `names`: only which they are is used, the same object for every bot of one reading. */
  skills(bot: BotRecord, auth: RequestAuth, names?: SkillNames): ReturnType<typeof shownSkills>;
  memory(botId: string): MemoryOverview["topics"];
  /** The nodes whose items are used whole; of the other bots, only the names are. Left out, all of them. */
  open?: ReadonlySet<string>;
  /** The team's computer the bot uses for being where it is. */
  computer(bot: BotRecord): Pick<TeamComputerRecord, "id" | "name" | "unit"> | undefined;
}

type Came = { origin: StudioOrigin; meaning: StudioMeaning };
const OWN: Came = { origin: { kind: "own" }, meaning: "assigned" };
/** `leftOut`: the bot itself goes without it. */
const inherited = (from: string | undefined, leftOut = false): Came =>
  ({ origin: { kind: leftOut ? "blocked" : "inherited", ...(from === undefined ? {} : { from }) }, meaning: "granted" });

/** Which of what is released to it a bot uses. */
export type ToolChoice = Pick<BotRecord, "mcpServers" | "composio" | "connectorTools" | "connectorScopes">;
/** Whether the bot itself goes without this resource, released to it or not. */
export const leavesOut = (bot: ToolChoice, family: "mcp" | "app", name: string): boolean => (family === "mcp"
  ? Boolean(bot.mcpServers && !bot.mcpServers.includes(name))
  : bot.composio === false || (bot.connectorTools !== undefined && !Object.hasOwn(bot.connectorTools, name)) || (bot.connectorScopes !== undefined && !Object.hasOwn(bot.connectorScopes.apps, name)));

type ShownSkills = ReturnType<typeof shownSkills>;
/** How a bot by itself goes without a skill it is shown, or null when it can't: one given to it alone is taken away, and
 * the project's comes with the folder. */
export function skillKind(skill: Pick<ShownSkills["skills"][number], "origin" | "via">): "own" | "imported" | "native" | "library" | null {
  if (skill.origin === "library") return skill.via === "everyBot" || skill.via === "group" ? "library" : null;
  return skill.origin === undefined || skill.origin === "private" ? "own" : skill.origin === "imported" || skill.origin === "native" ? skill.origin : null;
}

export interface OriginDeps {
  /** Whom each resource is released to. */
  targets(resource: ResourceKey): ReadonlySet<string>;
  lineOf(botId: string): readonly string[];
  leftOut: boolean;
}

/** How a resource released to the bot got to it: its own release first, then the closest group, then everyone's. */
export function originOf(botId: string, resource: ResourceKey, { targets, lineOf, leftOut }: OriginDeps): StudioOrigin & { meaning: StudioMeaning } {
  const to = targets(resource);
  const from = () => { const group = lineOf(botId).find((id) => to.has(groupTarget(id))); return group === undefined ? STUDIO_ROOT : nodeId("unit", group); };
  const { origin, meaning } = to.has(botTarget(botId)) ? OWN : inherited(from(), leftOut);
  return { ...origin, meaning };
}

export function readItems(viewer: StudioViewer, deps: ItemsDeps): { items: StudioItem[]; withheld: ReadonlySet<string>; unavailable: string[] } {
  const { auth, visible, person } = viewer;
  const releases = may(auth, "connectors.manage"), computers = may(auth, "bots.trust");
  const items: StudioItem[] = [], withheld = new Set<string>(), unavailable: string[] = [];
  const told: BotRecord[] = [];
  for (const bot of deps.bots()) {
    if (bot.hidden || !visible.bot(bot.id)) continue;
    if (may(auth, "bots.manage") || visible.responsibleFor(bot.id) || botOwner(bot) === person) told.push(bot);
    else withheld.add(bot.id);
  }

  /** Where it came from is named only to who manages connectors (P3). */
  const known = ({ origin: { from, ...origin }, meaning }: Came): Came => ({ origin: releases && from !== undefined ? { ...origin, from } : origin, meaning });
  const item = (holder: string, family: string, name: string, came: Came, more: { state?: string; can?: StudioAction[]; key?: string } = {}): StudioItem =>
    ({ id: studioItemId(holder, family, more.key ?? name), holder, family, name, ...(more.state ? { state: more.state } : {}), ...known(came), can: more.can ?? [] });
  /** A family is all there or named as missing: half of one would read as the whole. */
  const family = (name: string, read: () => StudioItem[]) => {
    try {
      items.push(...read());
    } catch (error) {
      console.error(`the ${name} of the Studio's reading could not be read:`, error);
      unavailable.push(name);
    }
  };
  const ofBots = (name: string, read: (bot: BotRecord, holder: string) => StudioItem[]) => family(name, () => told.flatMap((bot) => read(bot, nodeId("bot", bot.id))));

  const granted = deps.grants.atOnce(), appReleased = (botId: string, slug: string) => deps.appReleased(botId, slug, granted);
  const rows = () => {
    const targets = new Map<string, Set<string>>();
    for (const { resource, target } of deps.grants.list()) targets.set(resource, (targets.get(resource) ?? new Set()).add(target));
    return targets;
  };
  const none: ReadonlySet<string> = new Set();
  /** Leaving one out takes editing the bot; turning it on again, managing connections too, and nobody past the floor (host/bot-floor.ts). */
  const choosing = (op: string, bot: BotRecord, kind: "mcp" | "app", name: string, leftOut: boolean): StudioAction => {
    const manages = may(auth, "bots.manage") || (botOwner(bot) !== person && visible.responsibleFor(bot.id));
    if (visible.level(bot.id) !== "edit" || (leftOut && !manages && leavesOut(bot.managerLimits ?? {}, kind, name))) return action(op, false, "manages-bot");
    if (kind === "app" && bot.composio === false) return action(op, false, "apps-off");
    return action(op, !leftOut || releases || ownDmzBot(bot, person), "connectors.manage");
  };
  const withdraw = action("withdraw_resource", releases, "connectors.manage");
  const releasedOf = (kind: "mcp" | "app"): StudioItem[] => {
    if (!releases) return [];
    const living = new Set(deps.units().map((unit) => unit.id));
    return [...rows()].filter(([resource]) => resource.startsWith(`${kind}:`)).flatMap(([resource, targets]) => [...targets].flatMap((target) => {
      const group = target.startsWith("group:") ? target.slice("group:".length) : null;
      if (target !== "all" && (group === null || !living.has(group))) return [];
      return [item(group === null ? STUDIO_ROOT : nodeId("unit", group), kind, resource.slice(kind.length + 1), { origin: { kind: "own" }, meaning: "granted" }, { can: [withdraw] })];
    }));
  };
  const came = (targets: Map<string, Set<string>>, botId: string, resource: ResourceKey, leftOut: boolean): Came => {
    const { meaning, ...origin } = originOf(botId, resource, { targets: (one) => targets.get(one) ?? none, lineOf: deps.lineOf, leftOut });
    return { origin, meaning };
  };

  family("mcp", () => {
    const targets = rows(), servers = deps.servers();
    const kept = new Set(servers.filter(({ server }) => server.bot).map(({ name }) => name));
    return [...releasedOf("mcp"), ...told.flatMap((bot) => botResources(bot, { servers, apps: [], granted, appReleased }).mcp.flatMap(({ name, enabled, released }) => {
      if (!released && !kept.has(name)) return [];
      const leftOut = leavesOut(bot, "mcp", name);
      const how = kept.has(name) ? OWN : came(targets, bot.id, mcpResource(name), leftOut);
      const state = !enabled ? "disabled" : leftOut && how.origin.kind === "own" ? "off" : undefined;
      return [item(nodeId("bot", bot.id), "mcp", name, how, { ...(state ? { state } : {}), can: [choosing("set_bot_servers", bot, "mcp", name, leftOut), ...(how.origin.kind === "own" && !kept.has(name) ? [withdraw] : [])] })];
    }))];
  });

  family("app", () => {
    const { apps } = deps, targets = rows();
    if (!apps) throw new Error("the connected apps are not known");
    return [...releasedOf("app"), ...told.flatMap((bot) => botResources(bot, { servers: [], apps, granted, appReleased }).apps.flatMap(({ slug, released }) => {
      if (!released) return [];
      const leftOut = leavesOut(bot, "app", slug);
      const how = came(targets, bot.id, appResource(slug), leftOut);
      return [item(nodeId("bot", bot.id), "app", slug, how, { ...(leftOut && how.origin.kind === "own" ? { state: "off" } : {}), can: [
        choosing("set_bot_app", bot, "app", slug, leftOut),
        ...(how.origin.kind === "own" ? [withdraw] : []),
      ] })];
    }))];
  });

  // By id: the screen has its words. Who is told the bot's items edits the bot or manages it, and either may disconnect.
  ofBots("capability", (bot, holder) => connectionsOf(bot).map((id) => item(holder, "capability", id, OWN, {
    ...(stillOff(bot, id, deps.profileOff) ? { state: "off" } : {}), can: [action("disconnect_bot", true, "manages-bot")],
  })));

  const names: SkillNames = {};
  ofBots("skill", (bot, holder) => {
    const { skills, library = [] } = deps.skills(bot, auth, deps.open === undefined || deps.open.has(holder) ? undefined : names);
    const by = (via: LibraryGrant | undefined, leftOut = false): Came =>
      (via === "everyBot" ? inherited(STUDIO_ROOT, leftOut) : via === "group" && bot.unitId ? inherited(nodeId("unit", bot.unitId), leftOut) : OWN);
    // Who is told the bot's items is who its skill routes let in.
    const can = [action("set_bot_skill", true, "manages-bot")];
    return [
      // One on all of a person's bots, or brought in for every bot of the server, comes from no node of the tree.
      ...skills.map((skill) => item(holder, "skill", skill.name, skill.allBots || skill.origin === "imported" ? inherited(undefined) : by(skill.via), { ...(skill.enabled ? {} : { state: "off" }), ...(skillKind(skill) ? { can } : {}) })),
      ...refusedSkills(bot, library).map((skill) => item(holder, "skill", skill.name, by(skill.via, true), { ...(skill.enabled ? {} : { state: "off" }), can })),
    ];
  });

  ofBots("memory", (bot, holder) => [{ name: MEMORY_INDEX, path: MEMORY_INDEX }, ...deps.memory(bot.id)]
    .map(({ name, path }) => item(holder, "memory", name, OWN, { key: path, ...(bot.memoryEnabled === false ? { state: "off" } : {}) })));
  ofBots("folder", (bot, holder) => (bot.cwd ? [item(holder, "folder", bot.cwd, OWN)] : []));
  if (computers) ofBots("computer", (bot, holder) => {
    const computer = deps.computer(bot);
    return computer ? [item(holder, "computer", computer.name, inherited(computer.unit === undefined ? STUDIO_ROOT : nodeId("unit", computer.unit)), { key: computer.id })] : [];
  });
  ofBots("coordination", (bot, holder) => {
    const unitId = visible.groupOf(bot.id), unit = deps.units().find((one) => one.id === unitId);
    return unit && visible.leadsOf(unitId).includes(bot.id) ? [item(holder, "coordination", unit.name, OWN, { key: unit.id })] : [];
  });
  return { items, withheld, unavailable };
}
