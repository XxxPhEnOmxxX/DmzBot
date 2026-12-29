// Under whose authority a bot that a bot creates is born (2026-12-27-89): the turn's person, or, with nobody watching,
// the automation's responsible and only with access given. born-connections.ts has the rule itself.
import { botOwner } from "../../shared/bot-owner.ts";
import type { BotModel } from "../../shared/bot-models.ts";
import { CONNECTION_IDS, connectionsOf, type ConnectionId } from "../../shared/connections.ts";
import type { Permission } from "../../shared/identity/permissions.ts";
import { modelResources, resourcesLacked, type ResourceReach } from "../bot-models.ts";
import { floorOf } from "../manager-limits.ts";
import type { ProfileOff } from "../never-wider.ts";
import type { BotRecord } from "../store.ts";
import type { NewBotMissing } from "../../packages/phone-protocol/src/team-setup.ts";
import { bornConnections } from "./born-connections.ts";

export interface BornHostDeps {
  bot(id: string): BotRecord | null | undefined;
  /** The one person this turn works for; null when there is none, or more than one. */
  requester(threadId: string): string | null;
  /** Null when somebody is watching the turn. */
  automation(botId: string, threadId: string): { responsible: string | null; givesAccess: boolean } | null;
  holds(person: string, permission: Permission): boolean;
  /** They answer for the bot's group. */
  responds(person: string, botId: string): boolean;
  profileOff: ProfileOff;
  /** The administrator's saved choices for new bots, as limits: what only who manages bots goes past. */
  defaults?(): Partial<BotRecord>;
  model(id: string): BotModel | undefined;
  company: ResourceReach;
}

export function createBornHost(deps: BornHostDeps) {
  return (creatorId: string, threadId: string, asked: readonly ConnectionId[], draft: BotRecord, modelId?: string): { connected: ConnectionId[]; missing: NewBotMissing[] } => {
    const creator = deps.bot(creatorId), automation = deps.automation(creatorId, threadId);
    const person = automation ? automation.responsible : deps.requester(threadId);
    const who = {
      person,
      holds: (permission: Permission) => person !== null && deps.holds(person, permission),
      edits: person !== null && (botOwner(draft) === person || deps.holds(person, "bots.manage")),
      responds: person !== null && deps.responds(person, draft.id),
    };
    const model = modelId === undefined ? undefined : deps.model(modelId);
    const wanted = CONNECTION_IDS.filter((id) => asked.includes(id) || model?.connections.includes(id));
    const limits = deps.defaults?.();
    const born = bornConnections({ asked: wanted, creator: creator ? connectionsOf(creator) : [], who,
      bot: limits ? { ...draft, managerLimits: floorOf(limits) } : draft,
      unattended: automation !== null, givesAccess: automation?.givesAccess === true }, deps.profileOff);
    if (!model) return born;
    // With nobody watching and no access given, the responsible's own apps are not lent either.
    const lends = !automation || automation.givesAccess;
    return { connected: born.connected, missing: [...born.missing, ...resourcesLacked(modelResources(model), draft.id, lends && person !== null ? person : undefined, deps.company)] };
  };
}
