import type { ConnectionId } from "./connections.ts";
import type { ModelSelection } from "./wire.ts";

/** A new bot made in a group (2026-12-13-11 F6a3b). Set by the server, never by the plan the model writes. */
export interface TeamSetupGroup {
  unitId: string;
  name: string;
  /** Whose authority put it there: who asked, and the bot's owner. Asked again when the setup applies. */
  by: string[];
  approvalMode?: "ask" | "auto";
  capabilityProfile?: import("./capability-profiles.ts").CapabilityProfileId;
}

export interface TeamSetupFields {
  name?: string;
  title?: string;
  description?: string;
  soul?: string;
  /** Create only: the folder the new bot's tools work in. "" = private workspace. */
  cwd?: string;
  modelSelection?: ModelSelection;
  chiefOfStaff?: boolean;
  /** Create only: what was asked for the new bot. It is born with what the rule allows of it (2026-12-27-89). */
  connections?: ConnectionId[];
  /** Create only: the bot model (shared/bot-models.ts) asked for, which is not the AI one. The bot never carries it. */
  model?: string;
  /** Update only: the bot's MCP servers by name. Applies like the plan's other changes. */
  mcpServers?: string[];
}

export interface TeamSetupOperation {
  action: "create" | "update";
  botId: string;
  threadId?: string;
  fields: TeamSetupFields;
  expectedRevision?: string;
  /** Create only: the bot it is a copy of, whose limits it is made with. */
  copyFromBotId?: string;
}

/** A connection asked for a new bot that it was not born with, why, and whom to ask. */
export interface NewBotMissing { item: ConnectionId | `app:${string}` | `mcp:${string}`; because: string; who: string }

export interface TeamSetupResult {
  state: "applied" | "denied" | "cancelled" | "failed";
  bots: Array<{ id: string; name: string; action: "created" | "updated" | "deleted"; modelSelection?: ModelSelection; chiefOfStaff?: boolean; missing?: NewBotMissing[] }>;
  newTeams: string[];
  error?: string;
  /** MCP servers the plan asked for and left out, because they are not released to that bot. */
  notReleased?: TeamSetupNotReleased[];
}

export type TeamSetupNotReleased = { botId: string; mcpServers: string[] };

/** The complete, reviewed operation. Of the execution permissions it changes only a bot's MCP server list. */
export interface TeamSetupRequest {
  version: 1;
  requestId: string;
  botId: string;
  threadId: string;
  reason: string;
  createdAt: number;
  requesterRevision: string;
  operations: TeamSetupOperation[];
  newTeams: string[];
  group?: TeamSetupGroup;
  deletion?: { botId: string; name: string; expectedRevision: string };
  result?: TeamSetupResult;
  /** Left out when the plan was read; the result repeats it with what was left out on applying. */
  notReleased?: TeamSetupNotReleased[];
  resumed?: boolean;
  /** Set when the setup applied on its own (direct-apply.ts) and Undo can reverse it. */
  undo?: TeamSetupUndo;
}

/** Undo deletes the bots a setup created while still unused, gives each updated bot back the values the card showed and
 * the lead its earlier teams; `revisions` pin every bot it touched as it applied, so a later change refuses Undo. */
export interface TeamSetupUndo {
  created: string[];
  before: Array<{ botId: string; fields: TeamSetupFields; managedSections?: string[] | null }>;
  revisions: Record<string, string>;
}

/** A new bot gets no cloud computer until the person writes in its chat, unless it is set to work on one (it then starts one on its first turn), uses a VPS or the team's computer. */
export function startsWithoutCloudComputer(bot: { computer?: string; cloudBackend?: string }, place: { cloudOn: boolean; teamComputer: boolean }): boolean {
  return place.cloudOn && !place.teamComputer && bot.cloudBackend !== "vps" && bot.computer !== "cloud";
}

/** Told to a lead about a bot it just made that has no cloud computer of its own yet. */
export function noCloudComputerNote(name: string): string {
  return ` @${name} has no cloud computer yet: work you hand it runs without one until the person writes to it in its own chat, which sets one up. If its first job needs a computer, tell the person that in one line.`;
}

/** The lead's resumed turn once its team setup card is decided. `lacksComputer` names newly created bots with no cloud computer yet. */
export function teamSetupDecisionText(request: TeamSetupRequest, lacksComputer: (botId: string) => boolean): string {
  const bare = request.result?.state === "applied" ? request.result.bots.filter((bot) => bot.action === "created" && lacksComputer(bot.id)) : [];
  return `DmzBot team setup decision ${request.requestId}: ${JSON.stringify(request.result)}. Report this exact result and continue the user's already requested work. Do not ask for confirmation again or repeat this setup/deletion. A denied or cancelled operation did not authorize any substitute action. Existing thread models were not changed.${bare.map((bot) => noCloudComputerNote(bot.name)).join("")}`;
}
