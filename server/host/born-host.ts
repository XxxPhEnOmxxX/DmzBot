// Under whose authority a bot that a bot creates is born (2026-12-27-89): the turn's person, or, with nobody watching,
// the automation's responsible and only with access given. born-connections.ts has the rule itself.
import { botOwner } from "../../shared/bot-owner.ts";
import { connectionsOf, type ConnectionId } from "../../shared/connections.ts";
import type { Permission } from "../../shared/identity/permissions.ts";
import type { ProfileOff } from "../never-wider.ts";
import type { BotRecord } from "../store.ts";
import { bornConnections, type BornMissing } from "./born-connections.ts";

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
}

export function createBornHost(deps: BornHostDeps) {
  return (creatorId: string, threadId: string, asked: readonly ConnectionId[], draft: BotRecord): { connected: ConnectionId[]; missing: BornMissing[] } => {
    const creator = deps.bot(creatorId), automation = deps.automation(creatorId, threadId);
    const person = automation ? automation.responsible : deps.requester(threadId);
    const who = {
      person,
      holds: (permission: Permission) => person !== null && deps.holds(person, permission),
      edits: person !== null && (botOwner(draft) === person || deps.holds(person, "bots.manage")),
      responds: person !== null && deps.responds(person, draft.id),
    };
    return bornConnections({ asked, creator: creator ? connectionsOf(creator) : [], who, bot: draft,
      unattended: automation !== null, givesAccess: automation?.givesAccess === true }, deps.profileOff);
  };
}
