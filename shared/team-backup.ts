import { normalizeConnectorScopes, type ConnectorScopes } from "./connector-scopes.ts";
import { z } from "zod";
import { mascotBodyColorSchema, mascotFaceColorSchema, mascotMaterialSchema } from "./bot-avatar.ts";

import { CONNECTOR_SLUG_PATTERN, CONNECTOR_TOOL_NAME_PATTERN, MASCOT_COLOR_NAMES } from "./wire.ts";
import {
  MAX_DATE_MS, refineStoredInterval, storedCronScheduleSchema, storedIntervalWindowSchema, storedLimitResetAtSchema,
  storedLimitResetDefinition, storedWeekdaysSchema,
} from "./routine-schedule-schema.ts";
import { TOOL_GROUPS } from "./tool-groups.ts";
import { isCapabilityProfileId } from "./capability-profiles.ts";
import { CONNECTION_IDS, type ConnectionId } from "./connections.ts";
import { BOT_LIMIT_FIELDS, fileLevel, type FileLevel } from "./bot-limits.ts";
import { isSkillName } from "./skill-md.ts";

export const MAX_TEAM_BACKUP_BYTES = 50 * 1024 * 1024;
export const TEAM_BACKUP_CONTENTS = "Bot profiles, instructions, rooms, playbooks, routines, webhooks, app events, each bot's memory (MEMORY.md, topic notes and daily logs) and conversation text (all tasks and branches). Who manages the company's structure also takes its groups: tree, coordinators, resource bots and how they give out work, context and new-bot defaults, never their people.";
export const TEAM_BACKUP_GROUPS_LEFT_OUT = "Groups are not included: only someone who manages the company's structure backs them up.";
export const TEAM_BACKUP_GROUPS_NOT_RESTORED = "The groups in this file were not restored: only someone who manages the company's structure restores them. Its bots arrived without a group.";
export const TEAM_BACKUP_WAYS_IN = "Webhooks come back with a new address and secret, and app events need their account connected again. Both arrive off.";
export const TEAM_BACKUP_EXCLUSIONS = "Files, images, custom avatars, account connections, webhook addresses and secrets, model settings and the commands, folders and apps a bot was allowed are not included; its limits are, and what was connected to it comes back as far as whoever restores it may connect it. Action cards are saved as text. Memory is saved with secrets removed. Imported routines start paused; on a server, one made by someone else waits for its author to turn it on.";

const key = z.string().min(1).max(200);
const name = z.string().trim().min(1).max(200);
const timestamp = z.number().finite().nonnegative();
const color = z.enum(MASCOT_COLOR_NAMES);
export const goalHistoryWords = z.object({
  role: z.literal("bot"),
  text: z.string().max(2_000_000),
  textCode: z.enum([
    "chat.notice.exportedGoal.working", "chat.notice.exportedGoal.completed", "chat.notice.exportedGoal.needs-input", "chat.notice.exportedGoal.blocked",
    "chat.notice.exportedGoal.limit-reached", "chat.notice.exportedGoal.paused", "chat.notice.exportedGoal.stopped", "chat.notice.exportedGoal.failed",
  ]),
  textParams: z.object({ before: z.string().max(2_000_000), content: z.string().max(2_000_000) }),
});
const message = z.object({
  id: key,
  role: z.enum(["bot", "user"]),
  text: goalHistoryWords.shape.text,
  /** Optional fixed goal-history wording; older readers retain the English text. */
  textCode: goalHistoryWords.shape.textCode.optional(),
  textParams: goalHistoryWords.shape.textParams.optional(),
  at: timestamp,
  parentId: key.nullable(),
  replyToId: key.optional(),
  from: z.object({ botId: key, name, color: z.string().max(40) }).optional(),
  peerPost: z.object({ unattended: z.boolean().optional() }).optional(),
  /** A card the server built from records: it replays to a bot as records, never as the bot's own words. */
  serverCard: z.literal(true).optional(),
});
export type BackupLevel = FileLevel;
const skillNames = z.array(z.string().refine(isSkillName)).max(5_000);
const dollars = z.number().finite().positive().max(1_000_000).optional(), tokens = z.number().int().positive().max(1_000_000_000_000).optional();
const task = z.object({
  key,
  /** Only where the conversation asks more than its bot. */
  approvalMode: fileLevel.exclude(["full"]).optional(),
  title: z.string().max(2_000),
  createdAt: timestamp,
  // Travels only when the first message already named this task, so a
  // restore cannot re-arm one generated title on a row that used it.
  titleFromFirstMessage: z.literal(true).optional(),
  titleMode: z.enum(["automatic", "manual"]).optional(),
  /** Read by nothing; kept so a backup that has it still restores. */
  outside: z.literal(true).optional(),
  openedBy: z.object({ botId: key, name, at: timestamp, kind: z.enum(["pair", "work", "consult"]).optional() }).optional(),
  closedBy: z.object({ botId: key, name, at: timestamp }).optional(),
  /** Only true travels; absence is unpinned. */
  pinned: z.literal(true).optional(),
  /** A conversation's own turn limit, in minutes without progress. Absence keeps the group default. */
  turnTimeoutMinutes: z.number().int().min(1).max(1_440).optional(),
  activeLeafId: key.nullable(),
  messages: z.array(message).max(100_000),
});
const owner = {
  key,
  name,
  /** Older files carry it: read, and ignored. */
  section: z.string().max(200).optional(),
  activeTask: key,
  tasks: z.array(task).min(1).max(10_000),
};
const playbook = z.object({
  key, name, summary: z.string().max(24_000),
  triggers: z.array(z.string().max(2_000)).max(100),
  instructions: z.string().max(200_000),
});
const schedule = z.discriminatedUnion("type", [
  storedCronScheduleSchema,
  z.object({ type: z.literal("limit_reset"), ...storedLimitResetDefinition, at: storedLimitResetAtSchema }).strict(),
  z.object({ type: z.literal("once"), at: z.number().finite().min(-MAX_DATE_MS).max(MAX_DATE_MS) }),
  z.object({ type: z.literal("daily"), time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/), weekdays: z.array(z.number().int().min(0).max(6)).min(1).max(7) }),
  z.object({
    type: z.literal("interval"),
    everyMinutes: z.number().int().min(5).max(1_440),
    anchorAt: z.number().int().nonnegative().max(MAX_DATE_MS),
    weekdays: storedWeekdaysSchema.optional(),
    window: storedIntervalWindowSchema.optional(),
    endsAt: z.number().int().nonnegative().max(MAX_DATE_MS).optional(),
  }).strict().superRefine((value, context) => refineStoredInterval(value, context)),
]);
// A bot's memory travels with it, in the same plain markdown it lives in:
// the person's accumulated corrections are part of who the bot is. The
// name gates match the server's (one plain segment ending in .md; a day
// for logs), so an import can never write outside the memory folder.
const memoryText = z.string().max(2_000_000);
const memory = z.object({
  file: memoryText,
  topics: z.array(z.object({ name: z.string().regex(/^[\w][\w .-]{0,199}\.md$/), text: memoryText })).max(1_000),
  logs: z.array(z.object({ name: z.string().regex(/^\d{4}-\d{2}-\d{2}\.md$/), text: memoryText })).max(10_000),
});

// A group (ADR 0014). Nothing here names a person, so no file gives anyone access. The bounds are the server's
// (server/identity/org.ts, server/unit-context.ts), and a default only ever narrows what a new bot may do.
export const BACKUP_UNIT_LIMITS = { depth: 5, units: 500, name: 60, label: 40, textBytes: 24_000 } as const;
const unitText = z.string().refine((value) => new TextEncoder().encode(value).byteLength <= BACKUP_UNIT_LIMITS.textBytes, { error: `group text must be at most ${BACKUP_UNIT_LIMITS.textBytes} bytes` });
const unit = z.object({
  key,
  parentKey: key.optional(),
  name: z.string().trim().min(1).max(BACKUP_UNIT_LIMITS.name),
  label: z.string().max(BACKUP_UNIT_LIMITS.label),
  defaultLevel: z.enum(["view", "chat"]),
  context: unitText.optional(),
  defaults: z.object({ soul: unitText.optional(), approvalMode: z.literal("ask").optional(), capabilityProfile: z.string().refine(isCapabilityProfileId, "no such profile").optional() }).strict().optional(),
  coordinatorKey: key.optional(),
  /** Its resource bot and how it gives out demands (server/identity/unit-work.ts), both by the bots' keys. Whom the bot
   * turns to is a person, so it stays behind. */
  work: z.object({
    botKey: key.optional(),
    pick: z.enum(["load", "order", "type"]).optional(),
    types: z.array(z.object({ type: z.string().trim().min(1).max(BACKUP_UNIT_LIMITS.label), botKeys: z.array(key).min(1).max(20) })).max(20)
      .refine((all) => new Set(all.map(({ type }) => type.toLocaleLowerCase())).size === all.length, "each type once").optional(),
  }).optional(),
});

/** The private backup is the one portable format grants travel in, so the
 * shape is checked with the same patterns the store validates patches
 * against. Shareable exports never carry grants at all, and an import
 * always lands bots grant-less whatever the file says. */
const connectorTools = z.record(
  z.string().regex(CONNECTOR_SLUG_PATTERN),
  z.object({ tools: z.union([z.literal("*"), z.array(z.string().regex(CONNECTOR_TOOL_NAME_PATTERN)).min(1).max(500)]) }),
);

/** The same as a limit, where an app with no tool at all says something. */
const heldTools = z.record(z.string().regex(CONNECTOR_SLUG_PATTERN), z.object({ tools: z.union([z.literal("*"), z.array(z.string().regex(CONNECTOR_TOOL_NAME_PATTERN)).max(500)]) }));

/** A responder kind from a newer release restores as the room's first
 * member as lead (what a room without one does) instead of refusing the
 * whole backup. Malformed values still fail the schema. */
function knownRoomResponder(value: unknown): unknown {
  if (!value || typeof value !== "object" || Array.isArray(value)) return value;
  const group = value as { memberIds?: unknown; defaultResponder?: unknown };
  const kind = group.defaultResponder && typeof group.defaultResponder === "object"
    ? (group.defaultResponder as { kind?: unknown }).kind : undefined;
  if (typeof kind !== "string" || ["member", "everyone", "mentions", "auto"].includes(kind)) return value;
  const first = Array.isArray(group.memberIds) && typeof group.memberIds[0] === "string" ? group.memberIds[0] : undefined;
  return { ...group, defaultResponder: first ? { kind: "member", botId: first } : { kind: "mentions" } };
}

const backupSchema = z.object({
  format: z.literal("dmzbot.backup"),
  version: z.literal(1),
  name,
  exportedAt: timestamp,
  warnings: z.array(z.string().max(2_000)).max(4_000).default([]),
  /** Bots the exporter sees that are not in the file, for a caller to tell a whole backup from part of one. */
  botsLeftOut: z.number().int().nonnegative().optional(),
  bots: z.array(z.object({
    ...owner,
    title: z.string().max(2_000),
    description: z.string().max(200_000),
    // Same UTF-8 limit as the profile editor (this schema also runs in the browser).
    soul: z.string().refine((value) => new TextEncoder().encode(value).byteLength <= 24_000, {
      error: "standing instructions must be at most 24000 bytes",
    }).optional(),
    color,
    mascotExpression: z.string().max(80).optional(),
    avatarId: z.string().max(40).optional(),
    mascotBody: z.string().max(40).optional(),
    mascotFaceColor: mascotFaceColorSchema.optional(),
    mascotBodyColor: mascotBodyColorSchema.optional(),
    mascotMaterial: mascotMaterialSchema.optional(),
    // Written by older servers; accepted and never applied.
    chiefOfStaff: z.boolean().optional(),
    hidden: z.boolean(),
    playbooks: z.array(playbook).max(200),
    connectorTools: connectorTools.optional(),
    ...BOT_LIMIT_FIELDS,
    toolsOff: z.array(z.enum(TOOL_GROUPS)).max(TOOL_GROUPS.length).optional(),
    /** What was connected to it. The restore gives back only what whoever restores it may connect. */
    connections: z.array(z.enum(CONNECTION_IDS as [ConnectionId, ...ConnectionId[]])).max(CONNECTION_IDS.length).optional(),
    /** Only false and "off" are written and applied: a file can keep either from a bot, never give it one. */
    browser: z.boolean().optional(),
    computer: z.string().max(40).optional(),
    /** Always written: paused itself, with its group or with every bot. A file without it brings the bot back paused. */
    paused: z.boolean().optional(),
    /** Skills switched off for it: the library's, its engine's own and those brought in from a computer. */
    skillsOff: z.object({ library: skillNames, engine: skillNames, imported: skillNames }).optional(),
    /** Its own usage cap; the server's is not a bot's. */
    usageCap: z.object({ dailyUsd: dollars, monthlyUsd: dollars, dailyTokens: tokens, monthlyTokens: tokens }).optional(),
    networkAllow: z.array(z.string().max(300)).min(1).max(1_000).optional(),
    /** What who manages the bot closed on it, which its owner does not open; only in the file of who manages it. */
    managerLimits: z.object({
      composio: z.literal(false), connectorTools: heldTools, mcpServers: z.array(z.string().min(1).max(200)).max(1_000), toolsOff: z.array(z.enum(TOOL_GROUPS)).max(TOOL_GROUPS.length),
      connectorScopes: z.custom<ConnectorScopes>((value) => normalizeConnectorScopes(value) !== null, "Invalid app levels").transform((value) => normalizeConnectorScopes(value)!),
      browser: z.literal(false), helperModel: z.literal(false), memoryEnabled: z.literal(false), memoryUpkeep: z.literal(false), memoryLearnAboutMe: z.literal(false), voiceNotes: z.literal(false),
    }).partial().strict().optional(),
    memory: memory.optional(),
    /** The group the bot is in, by its key in `units`. */
    unitKey: key.optional(),
    unitSubgroups: z.literal(true).optional(),
  })).min(1).max(200),
  units: z.array(unit).max(BACKUP_UNIT_LIMITS.units).optional(),
  groups: z.array(z.preprocess(knownRoomResponder, z.object({
    ...owner,
    memberIds: z.array(key).max(200),
    dm: z.boolean(),
    bulletin: z.string().max(200_000),
    defaultResponder: z.discriminatedUnion("kind", [
      z.object({ kind: z.literal("member"), botId: key }),
      z.object({ kind: z.literal("everyone") }),
      z.object({ kind: z.literal("mentions") }),
      z.object({ kind: z.literal("auto"), fallbackBotId: key.optional() }),
    ]),
  }))).max(2_000),
  routines: z.array(z.object({
    name, prompt: z.string().trim().min(1).max(200_000),
    target: z.enum(["bot", "room-goal"]), botId: key, botIds: z.array(key).max(10).optional(), groupId: key.optional(),
    runOn: z.enum(["computer", "cloud"]), schedule,
    durationMinutes: z.number().finite().positive(),
    timeoutMinutes: z.number().int().min(5).max(1_440).optional(),
    checks: z.array(z.enum(["calendar", "mail", "runs"])).max(3).optional(),
    access: z.literal("read-and-draft").optional(),
    deliver: z.literal("brief").optional(),
    /** Server mode: whose it is. The import gives it back to them, turned off until they turn it on. */
    createdBy: z.string().max(40).optional(),
    unconfirmed: z.literal(true).optional(),
    // Code and args only: the import reads the code again and approves it, or leaves the routine out where scripts don't run.
    script: z.object({ code: z.string().min(1).max(32 * 1024), args: z.unknown().optional() }).strict().optional(),
  })).max(2_000),
  /** Read and checked one by one as they are restored (server/team-backup-automations.ts): a bad one stays out alone. */
  webhooks: z.array(z.record(z.string(), z.unknown())).max(2_000).optional(),
  appEvents: z.array(z.record(z.string(), z.unknown())).max(2_000).optional(),
});

export type TeamBackup = z.infer<typeof backupSchema>;
export type BackupBot = TeamBackup["bots"][number];
export type BackupTask = z.infer<typeof task>;
export type BackupUnit = z.infer<typeof unit>;

/** Validate the whole reference graph before an import can write anything.
 * All keys are file-local; none are ever used as destination record IDs. */
export function parseTeamBackup(input: unknown): TeamBackup {
  const parsed = backupSchema.safeParse(input);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new Error(`Invalid backup: ${issue.path.join(".") || "file"}: ${issue.message}`);
  }
  const backup = parsed.data;
  // Security: an answer narrowed to a reader who may not edit the bot loses its instructions and its tool limits together.
  // Restored from it, the bot would be able to do more than the original.
  const cut = backup.bots.find((bot) => bot.soul === undefined);
  if (cut) throw new Error(`Invalid backup: “${cut.name}” came without its settings (its instructions and tool limits), so its copy could do more than the original. Export it again from the server it came from.`);
  const unique = (keys: string[], label: string) => {
    const set = new Set(keys);
    if (set.size !== keys.length) throw new Error(`Invalid backup: duplicate ${label}`);
    return set;
  };
  const bots = unique(backup.bots.map((bot) => bot.key), "bot key");
  const groups = unique(backup.groups.map((group) => group.key), "room key");
  unique((backup.units ?? []).map((one) => one.key), "group key");
  const units = new Map((backup.units ?? []).map((one) => [one.key, one]));
  for (const one of units.values()) {
    // A walk up longer than groups go is a loop or a tree too deep.
    for (let at = one, depth = 1; at.parentKey !== undefined; depth++) {
      const parent = units.get(at.parentKey);
      if (!parent) throw new Error("Invalid backup: unknown parent group");
      if (depth >= BACKUP_UNIT_LIMITS.depth) throw new Error("Invalid backup: groups go too deep or inside each other");
      at = parent;
    }
    if (one.coordinatorKey !== undefined && !backup.bots.some((bot) => bot.key === one.coordinatorKey && bot.unitKey === one.key)) {
      throw new Error("Invalid backup: a group's coordinator is not a bot of that group");
    }
  }
  if (backup.bots.some((bot) => bot.unitKey !== undefined && !units.has(bot.unitKey))) throw new Error("Invalid backup: unknown bot group");
  const unitOf = new Map(backup.bots.map((bot) => [bot.key, bot.unitKey]));
  for (const { key: unitKey, work } of units.values()) {
    for (const botKey of [...(work?.botKey === undefined ? [] : [work.botKey]), ...(work?.types ?? []).flatMap((one) => one.botKeys)]) {
      let at = unitOf.get(botKey);
      while (at !== undefined && at !== unitKey) at = units.get(at)?.parentKey;
      if (at === undefined) throw new Error("Invalid backup: a bot named for a group's work is not in that group or below it");
    }
  }
  for (const group of backup.groups) {
    if (group.memberIds.some((id) => !bots.has(id))) throw new Error("Invalid backup: unknown room member");
    unique(group.memberIds, "room member");
    const lead = group.defaultResponder.kind === "member" ? group.defaultResponder.botId
      : group.defaultResponder.kind === "auto" ? group.defaultResponder.fallbackBotId : undefined;
    if (lead !== undefined && !group.memberIds.includes(lead)) {
      throw new Error("Invalid backup: room responder is not a member");
    }
    if (group.dm && (group.memberIds.length !== 2 || group.tasks.length !== 1)) throw new Error("Invalid backup: invalid direct-message room");
  }
  for (const routine of backup.routines) {
    if (!bots.has(routine.botId) || routine.botIds?.some((botId) => !bots.has(botId))) throw new Error("Invalid backup: unknown routine bot");
    if (routine.target === "room-goal") {
      if (routine.runOn !== "computer") throw new Error("Invalid backup: room goals must run on this computer");
      const group = backup.groups.find((candidate) => candidate.key === routine.groupId);
      if (routine.groupId !== undefined && (!groups.has(routine.groupId) || !group || group.dm || !group.memberIds.includes(routine.botId))) {
        throw new Error("Invalid backup: unknown routine room or coordinator");
      }
    }
  }
  for (const entry of [...backup.bots, ...backup.groups]) {
    const tasks = unique(entry.tasks.map((task) => task.key), "task key");
    if (!tasks.has(entry.activeTask)) throw new Error("Invalid backup: unknown active task");
    for (const task of entry.tasks) {
      const messages = unique(task.messages.map((message) => message.id), "message key");
      const seen = new Set<string>();
      for (const message of task.messages) {
        // Parents must precede children: rejects cycles and dangling branches.
        if (message.parentId !== null && !seen.has(message.parentId)) throw new Error("Invalid backup: invalid conversation branch");
        if (message.replyToId && !messages.has(message.replyToId)) throw new Error("Invalid backup: unknown reply");
        seen.add(message.id);
      }
      if (task.activeLeafId !== null && !messages.has(task.activeLeafId)) throw new Error("Invalid backup: unknown conversation head");
    }
  }
  return backup;
}
