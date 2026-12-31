// What a file does with each field of a bot: a team backup, and a package or template, which carries the same limits. Security invariant: a restored bot never starts with more than the
// original had. What narrows a bot travels; what cannot travel starts at its most closed; what was given to it is given again.
import { isDeepStrictEqual } from "node:util";

import { approvalModeFor, threadApproval, type ApprovalFields, type ApprovalMode } from "../shared/approval-mode.ts";
import type { PackageAgent } from "../shared/package-format.ts";
import type { BackupBot, BackupLevel } from "../shared/team-backup.ts";
import type { ToolScope } from "../shared/tool-scope.ts";
import { readDestinationList } from "./agent-network/destination-list.ts";
import { CONFIG_ONLY_FIELDS } from "../shared/bot-access.ts";
import { helperModelAllowed } from "../shared/wire.ts";
import { NOWHERE } from "./stored-limits.ts";
import type { BotRecord, RETIRED_FIELDS } from "./store.ts";

/** - `carried`: as it is;
 * - `limit`: only where it narrows the bot (`limitsOf`, `restoredLimits`);
 * - `effect`: not itself, but what it takes away travels as a limit;
 * - `asked`: only what whoever restores it may connect, and the rest is written down as missing (team-backup-connections.ts);
 * - `closed`: starts at its most closed, for a person to open again;
 * - `new`: the importer's or the server's choice, as for any new bot;
 * - `left`: neither a limit nor access: how it answers, its state, what this installation knows of it. */
type Treatment = "carried" | "limit" | "effect" | "asked" | "closed" | "new" | "left";

/** Every field of a bot, but those dropped as a bot is read. A new one does not compile until it says here what a backup does with it. */
export const BACKUP_TREATMENT = {
  name: "carried", title: "carried", description: "carried", soul: "carried", color: "carried", hidden: "carried", playbooks: "carried",
  avatarId: "carried", mascotExpression: "carried", mascotBody: "carried", mascotFaceColor: "carried", mascotBodyColor: "carried", mascotMaterial: "carried",
  tasks: "carried", threadId: "carried", unitId: "carried", unitSubgroups: "carried",
  approvalMode: "limit", autoApprove: "limit", toolScope: "limit", toolsOff: "limit", outbound: "limit", phoneApps: "limit", networkAllow: "limit",
  memoryEnabled: "limit", memoryUpkeep: "limit", memoryLearnAboutMe: "limit", helperModel: "limit", voiceNotes: "limit", xResearch: "limit", browserProfile: "limit", managerLimits: "limit", browser: "limit", computer: "limit",
  capabilityProfile: "effect", toolsOn: "effect",
  connections: "asked", composio: "closed", connectorTools: "closed", connectorScopes: "closed", mcpServers: "closed",
  cloudBackend: "closed", autoStartVps: "closed", vpsAlias: "closed", localVm: "closed", cwd: "closed", alwaysAllow: "closed", approvalGrant: "closed", teamFilesEdit: "closed",
  id: "new", createdAt: "new", createdBy: "new", visibility: "new", access: "new", modelSelection: "new", notifications: "new", unread: "new", resumeCursors: "new",
  onlyPeopleAdded: "left", yourAccess: "left", yourManage: "left", unitShared: "left", unitPlusPeople: "left", settingsOnly: "left", reportsTo: "left",
  soulHash: "left", soulDrift: "left", imageModelSelection: "left", fallback: "left", memoryModel: "left", liveOverride: "left", newThreadModel: "left",
  replyStyle: "left", lightPeerTurns: "left", parkDirectMessages: "left", cacheKeepWarm: "left", checkWork: "left", followUps: "left", recordBrowserSteps: "left",
  speakReplies: "left", voiceNoteEveryReply: "left", voice: "left", voicePlaybackRate: "left", liveVoice: "left",
  avatarUrl: "left", avatarCrop: "left", avatarZoom: "left", avatarFocusX: "left", avatarFocusY: "left", lastImageCrop: "left",
  mainThreadId: "left", mainThreadChoice: "left", mainThreadKept: "left", threadCounts: "left", projects: "left",
  waitingForTeammates: "left", rewound: "left", pinned: "left", pinnedMessageId: "left", movedTo: "left",
  busy: "left", activity: "left", defaultBot: "left", sidebarHidden: "left", welcomed: "left",
  installedPackage: "left", packageBase: "left",
  assignedSkills: "left", lastProfileRequestId: "left", lastTeamSetupReceipt: "left",
} as const satisfies Record<Exclude<keyof BotRecord, (typeof RETIRED_FIELDS)[number]>, Treatment>;

const SETUP: ReadonlySet<string> = new Set<string>([
  ...CONFIG_ONLY_FIELDS, ...Object.entries(BACKUP_TREATMENT).flatMap(([field, treatment]) => (["limit", "effect", "asked", "closed"].includes(treatment) ? [field] : [])),
]);
/** What a bot may do and works with, which only who edits it reads; who may reach the bot is another matter. */
export const isSetupField = (field: string): boolean => SETUP.has(field);

const OFF_ONLY = ["memoryEnabled", "memoryUpkeep", "memoryLearnAboutMe", "voiceNotes", "xResearch"] as const;

/** Which engine will run the bot is not known here, so a level only some engines have becomes the one all of them have. */
const portable = (mode: ApprovalMode): BackupLevel => (mode === "full" || mode === "auto" ? mode : "ask");
const levelOf = (bot: Pick<BotRecord, "approvalMode" | "autoApprove" | "approvalGrant">): BackupLevel =>
  portable(approvalModeFor({ approvalMode: bot.approvalMode, autoApprove: bot.autoApprove, approvalGrant: bot.approvalGrant?.threadOnly ? undefined : bot.approvalGrant }));
const RANK: Record<BackupLevel, number> = { ask: 0, auto: 1, full: 2 };

type Limits = Pick<BackupBot, "approvalMode" | "toolScope" | "toolsOff" | "outbound" | "phoneApps" | "networkAllow" | "browserProfile" | "helperModel" | (typeof OFF_ONLY)[number]>;

/** `bot` as its capability profile leaves it. The level is always said: a file without one is not trusted to mean none. */
export function limitsOf(bot: BotRecord): Limits {
  return {
    approvalMode: levelOf(bot),
    ...(bot.toolScope !== undefined ? { toolScope: structuredClone(bot.toolScope) } : {}),
    ...(bot.toolsOff?.length ? { toolsOff: [...bot.toolsOff] } : {}),
    ...(bot.outbound && bot.outbound.policy !== "allow" ? { outbound: { policy: "ask" as const } } : {}),
    ...(bot.phoneApps ? { phoneApps: { ...bot.phoneApps } } : {}),
    ...(bot.networkAllow?.length ? { networkAllow: [...bot.networkAllow] } : {}),
    ...(bot.browserProfile === "guest" ? { browserProfile: "guest" as const } : {}),
    ...(helperModelAllowed(bot) ? {} : { helperModel: false }),
    ...Object.fromEntries(OFF_ONLY.filter((field) => bot[field] === false).map((field) => [field, false])),
  };
}

/** A conversation's own level, when it asks more than its bot's. */
export function threadLevelOf(bot: BotRecord, thread: ApprovalFields & { threadId: string }): Exclude<BackupLevel, "full"> | undefined {
  const level = portable(approvalModeFor({ ...threadApproval(thread, bot), approvalGrant: bot.approvalGrant, threadId: thread.threadId }));
  return level !== "full" && RANK[level] < RANK[levelOf(bot)] ? level : undefined;
}

/** "full" is not granted by a file: such a bot runs at this server's own default, as any new one. */
export const restoredLevel = (level: BackupLevel): Pick<BotRecord, "approvalMode" | "autoApprove"> =>
  level === "full" ? { autoApprove: false } : { approvalMode: level, autoApprove: level === "auto" };

/** What a restored bot's record takes before its first save. */
export function restoredLimits(source: Limits & { name: string }): Partial<BotRecord> {
  const network = source.networkAllow && readDestinationList(source.networkAllow);
  if (source.networkAllow && !(network && "list" in network)) throw new Error(`Invalid backup: “${source.name}” names a network destination that cannot be read, so its copy could reach more than the original.`);
  return {
    ...restoredLevel(source.approvalMode ?? "ask"),
    // Absent would be allowed: every connected app, every MCP server released here, the browser and this computer.
    composio: false, connectorTools: {}, mcpServers: [], computer: "off", browser: false,
    ...(source.toolScope ? { toolScope: source.toolScope } : {}),
    ...(source.toolsOff?.length ? { toolsOff: source.toolsOff } : {}),
    ...(source.outbound ? { outbound: source.outbound } : {}),
    ...(source.phoneApps ? { phoneApps: source.phoneApps } : {}),
    ...(network && "list" in network ? { networkAllow: network.list } : {}),
    ...(source.browserProfile ? { browserProfile: source.browserProfile } : {}),
    ...(source.helperModel === false ? { helperModel: false } : {}),
    ...Object.fromEntries(OFF_ONLY.filter((field) => source[field] === false).map((field) => [field, false])),
  };
}

type Carried = Pick<PackageAgent, "name" | "tools" | "limits">;

/** `bot` as its capability profile leaves it, for a package: its limits but the places it may reach, which name the author's own. */
export function packageLimits(bot: BotRecord): Pick<PackageAgent, "tools" | "limits"> {
  const { toolsOff, networkAllow, ...limits } = limitsOf(bot);
  return { ...(toolsOff?.length ? { tools: { off: toolsOff } } : {}), limits: { ...limits, ...(networkAllow?.length ? { network: "closed" as const } : {}) } };
}

/** What a package's bot takes before its first save. One that says nothing of limits asks, and nothing it was given travels. */
export function importedLimits({ name, tools, limits: { network, ...limits } = {} }: Carried): Partial<BotRecord> {
  // A package says nothing of a browser or a computer: the bot goes without each until it is connected (connections.ts), so
  // no switch is written for that later connection to run into.
  const { browser: _browser, computer: _computer, ...narrowed } = restoredLimits({ name, ...limits, ...(tools?.off.length ? { toolsOff: tools.off } : {}), ...(network ? { networkAllow: [NOWHERE] } : {}) });
  return narrowed;
}

/** Only the tools both allow. */
export function bothScopes(now: ToolScope | undefined, released: ToolScope): ToolScope {
  const deny = [...new Set([...(now?.deny ?? []), ...(released.deny ?? [])])];
  const allow = now?.allow && released.allow ? now.allow.filter((tool) => released.allow!.includes(tool)) : now?.allow ?? released.allow;
  return { ...(allow ? { allow } : {}), ...(deny.length ? { deny } : {}) };
}

/** What a new release of a package takes away from the bot it brought: each limit the author added since `previous`, on top of
 * what the person chose. Never what would open it, and never a limit the person lifted that the author did not touch. */
export function limitsAddedBy(released: Carried, previous: Carried | undefined, bot: BotRecord): Partial<BotRecord> {
  const now = released.limits ?? {}, was = previous?.limits ?? {}, patch: Partial<BotRecord> = {};
  const changed = (field: keyof typeof now) => now[field] !== undefined && !isDeepStrictEqual(now[field], was[field]);
  const off = (released.tools?.off ?? []).filter((group) => !previous?.tools?.off.includes(group) && (!bot.toolsOff?.includes(group) || bot.toolsOn?.includes(group)));
  if (off.length) {
    patch.toolsOff = [...new Set([...(bot.toolsOff ?? []), ...off])];
    if (bot.toolsOn) patch.toolsOn = bot.toolsOn.filter((group) => !(off as string[]).includes(group));
  }
  if (now.approvalMode && now.approvalMode !== "full" && RANK[now.approvalMode] < RANK[was.approvalMode ?? "full"] && RANK[now.approvalMode] < RANK[levelOf(bot)]) {
    Object.assign(patch, restoredLevel(now.approvalMode));
  }
  if (changed("toolScope")) {
    const scope = bothScopes(bot.toolScope, now.toolScope!);
    if (!isDeepStrictEqual(scope, bot.toolScope)) patch.toolScope = scope;
  }
  if (changed("outbound") && bot.outbound?.policy !== "ask") patch.outbound = { policy: "ask" };
  if (changed("network") && !bot.networkAllow?.length) patch.networkAllow = [NOWHERE];
  if (changed("browserProfile") && bot.browserProfile !== "guest") patch.browserProfile = "guest";
  for (const field of ["helperModel", ...OFF_ONLY] as const) if (now[field] === false && changed(field) && bot[field] !== false) patch[field] = false;
  return patch;
}
