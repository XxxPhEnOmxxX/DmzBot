// A bot's limits as the disk holds them. Security invariant: absent means allowed, so a limit saved in a shape nobody
// reads is never dropped nor left to be read as absent: it becomes the most closed there is, and whoever loads says which.
import { isApprovalMode } from "../shared/approval-mode.ts";
import { isCapabilityProfileId } from "../shared/capability-profiles.ts";
import { connectionsOf, isConnectionId, type ConnectionId } from "../shared/connections.ts";
import { normalizeConnectorScopes } from "../shared/connector-scopes.ts";
import { normalizeOutboundPolicy } from "../shared/outbound.ts";
import { parseToolsOff, TOOL_GROUPS } from "../shared/tool-groups.ts";
import { readDestinationList } from "./agent-network/destination-list.ts";
import { parseBotAccess, storedVisibility } from "./bot-visibility.ts";
import { parseConnectorTools } from "./connector-tools.ts";
import type { BotRecord } from "./store.ts";
import type { BACKUP_TREATMENT } from "./team-backup-fields.ts";

/** A name no machine ever has (RFC 2606): a bot's list that is empty narrows nothing. */
export const NOWHERE = "none.invalid";

/** The limits someone who edits a bot sets without managing it, so the ones who manages it may hold them to. */
export type OwnersLimit = keyof NonNullable<BotRecord["managerLimits"]>;
/** Every one of them at its most closed. */
const MOST_CLOSED = {
  composio: false, connectorTools: {}, connectorScopes: { apps: {} }, mcpServers: [], toolsOff: [...TOOL_GROUPS], browser: false, helperModel: false,
  memoryEnabled: false, memoryUpkeep: false, memoryLearnAboutMe: false, voiceNotes: false,
} satisfies BotRecord["managerLimits"];
export const OWNERS_LIMITS: readonly OwnersLimit[] = [...Object.keys(MOST_CLOSED) as OwnersLimit[], "capabilityProfile", "toolsOn"];
/** Whether `value` is a floor (manager-limits.ts), each limit in it one the bot itself could have. */
function readsFloor(value: unknown): boolean {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  return Object.entries(value).every(([field, limit]) => (OWNERS_LIMITS as readonly string[]).includes(field) && CLOSED_WHEN_DAMAGED[field as OwnersLimit].reads(limit));
}

interface Rule { reads(value: unknown): boolean; closed(value: unknown): unknown }
const strings = (value: unknown) => Array.isArray(value) && value.every((one) => typeof one === "string");
const rule = (reads: Rule["reads"], closed: unknown): Rule => ({ reads, closed: () => structuredClone(closed) });
const flag = rule((value) => typeof value === "boolean", false);
/** What gives something, so without it the bot has less. */
const dropped = (reads: Rule["reads"]) => rule(reads, undefined);

type Treatments = typeof BACKUP_TREATMENT;
/** Every field that says what a bot may do. */
export type Limit = { [Field in keyof Treatments]: Treatments[Field] extends "limit" | "effect" | "asked" | "closed" ? Field : never }[keyof Treatments];

/** Every limit of a bot. A new one does not compile until it says here what a damaged one becomes. */
export const CLOSED_WHEN_DAMAGED = {
  approvalMode: rule(isApprovalMode, "ask"), autoApprove: flag,
  // Read as "nothing allowed" by every tool, and refused with its reason as a turn starts.
  toolScope: rule(() => true, undefined),
  toolsOff: rule((value) => parseToolsOff(value) !== null, TOOL_GROUPS), toolsOn: rule(strings, []), capabilityProfile: dropped(isCapabilityProfileId),
  // What gives: the ones known are kept, and a list that is not one is none.
  connections: { reads: (value) => Array.isArray(value) && value.every(isConnectionId), closed: (value) => connectionsOf({ connections: value as ConnectionId[] }) },
  composio: flag, connectorTools: rule((value) => parseConnectorTools(value).ok, {}), mcpServers: rule(strings, []),
  connectorScopes: {
    reads: (value) => normalizeConnectorScopes(value) !== null,
    // What a switched-off app had gives nothing until it is on again: alone in being damaged, it is forgotten, and that app
    // returns as one the bot never had, only reading.
    closed: (value) => normalizeConnectorScopes({ ...Object(value), off: {} }) ?? { apps: {} },
  },
  outbound: rule((value) => normalizeOutboundPolicy(value) !== null, { policy: "ask" }),
  networkAllow: {
    reads: (value) => { const read = readDestinationList(value); return read !== null && "list" in read; },
    closed(value) {
      const kept = (Array.isArray(value) ? value : []).filter((one) => { const read = readDestinationList([one]); return read !== null && "list" in read; });
      return kept.length ? kept : [NOWHERE];
    },
  },
  phoneApps: dropped((value) => typeof value === "object" && value !== null),
  browser: flag, browserProfile: rule((value) => typeof value === "string", "guest"),
  helperModel: flag, memoryEnabled: flag, memoryUpkeep: flag, memoryLearnAboutMe: flag, voiceNotes: flag, xResearch: flag, teamFilesEdit: dropped((value) => typeof value === "boolean"),
  computer: rule((value) => typeof value === "string" && ["cloud", "vm", "local", "browser", "off"].includes(value), "off"),
  // The store drops the first two itself, and an elevation left half-way is revoked there.
  cloudBackend: rule(() => true, undefined), autoStartVps: rule(() => true, undefined), approvalGrant: rule(() => true, undefined),
  vpsAlias: dropped((value) => typeof value === "string"), localVm: rule(() => true, undefined),
  cwd: dropped((value) => typeof value === "string"), alwaysAllow: dropped(strings),
  // It closes nothing by itself: the bot stays as it is, and only who manages it opens anything until they say what holds.
  managerLimits: rule(readsFloor, MOST_CLOSED),
  visibility: rule((value) => value === "admins" || (value !== null && storedVisibility(value) !== "admins"), "admins"),
  access: rule((value) => parseBotAccess(value, { allows: () => true, named: "" }).ok, { everyone: "none", people: {} }),
} as const satisfies Record<Limit | "visibility" | "access", Rule>;

/** Closes each damaged limit of `bot` in place, its conversations' own levels too, and names the fields it closed. */
export function closeDamagedLimits(bot: BotRecord): string[] {
  const record = bot as unknown as Record<string, unknown>, closed = new Set<string>();
  const close = (field: string, value: unknown) => {
    closed.add(field);
    if (value === undefined) delete record[field]; else record[field] = value;
  };
  // A profile nobody knows turns nothing off, and what it should have is lost.
  const profileLost = record.capabilityProfile !== undefined && !CLOSED_WHEN_DAMAGED.capabilityProfile.reads(record.capabilityProfile);
  for (const [field, { reads, closed: most }] of Object.entries(CLOSED_WHEN_DAMAGED)) {
    if (record[field] !== undefined && !reads(record[field])) close(field, most(record[field]));
  }
  if (profileLost) {
    close("toolsOff", [...TOOL_GROUPS]);
    delete record.toolsOn;
  }
  for (const task of bot.tasks ?? []) {
    if (task.approvalMode === undefined || isApprovalMode(task.approvalMode)) continue;
    Object.assign(task, { approvalMode: "ask", autoApprove: false });
    closed.add("approvalMode");
  }
  return [...closed];
}
