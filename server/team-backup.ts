import { floorWithoutProfile } from "./manager-limits.ts";
import { resolveAvatarId } from "../shared/ipe-avatar.ts";
import { newId, type ModelSelection } from "./contracts.ts";
import { botBodyId } from "../shared/bot-body.ts";
import { takeImportName } from "../shared/import-name.ts";
import type { BackupStructure } from "./team-backup-structure.ts";
import { MAX_TEAM_BACKUP_BYTES, parseTeamBackup, TEAM_BACKUP_GROUPS_LEFT_OUT, TEAM_BACKUP_GROUPS_NOT_RESTORED, TEAM_BACKUP_WAYS_IN, type BackupTask, type BackupUnit, type TeamBackup } from "../shared/team-backup.ts";
import type { BotVisibility } from "../shared/wire.ts";
import type { LimitsBeside } from "./team-backup-beside.ts";
import { limitsOf, restoredLevel, threadLevelOf } from "./team-backup-fields.ts";
import { type Reconnected, restoredStart, type Restoring } from "./team-backup-connections.ts";
import { connectionsOf } from "../shared/connections.ts";
import type { BotRecord, GroupRecord, Message, Store, TaskRecord } from "./store.ts";
import type { Routine, RoutineManager } from "./routines.ts";
import { savedAuthor, type Editor } from "./host/automation-authority.ts";
import { exportAutomations } from "./team-backup-automations.ts";
import type { AppTrigger } from "../shared/app-triggers.ts";
import type { WebhookTrigger } from "../shared/webhooks.ts";
import { redactSecretsInText } from "./redact.ts";
import { exportedGoalWords, restoredGoalWords } from "./team-backup-words.ts";
import {
  listMemoryLogs, listMemoryTopics, readMemoryFile, readMemoryLog, readMemoryTopic,
  writeMemoryFile, writeMemoryLog, writeMemoryTopic,
} from "./workspace.ts";

/** Scrubbed on the way out: files the bot's own tools wrote never passed the server's scrub. */
function memoryFor(botId: string): TeamBackup["bots"][number]["memory"] {
  const file = redactSecretsInText(readMemoryFile(botId).text);
  const topics = listMemoryTopics(botId).flatMap((topic) => {
    const text = readMemoryTopic(botId, topic.name);
    return text === null ? [] : [{ name: topic.name, text: redactSecretsInText(text) }];
  });
  const logs = listMemoryLogs(botId).flatMap((name) => {
    const text = readMemoryLog(botId, name);
    return text === null ? [] : [{ name, text: redactSecretsInText(text) }];
  });
  if (!file && !topics.length && !logs.length) return undefined;
  return { file, topics, logs };
}

function restoreMemory(botId: string, memory: NonNullable<TeamBackup["bots"][number]["memory"]>): void {
  if (memory.file) writeMemoryFile(botId, memory.file);
  for (const topic of memory.topics) writeMemoryTopic(botId, topic.name, topic.text);
  for (const log of memory.logs) writeMemoryLog(botId, log.name, log.text);
}

/** Readable history only: no executable cards, queue entries, approval requests, local paths or session handles. */
function messageText(message: Message) {
  const parts = [message.text ?? ""];
  if (message.card) parts.push(message.card.title, message.card.subtitle, ...message.card.options, message.card.answered ?? "");
  if (message.tool) parts.push(`[${message.tool.name}${message.tool.ok === false ? ": failed" : ""}]`);
  if (message.kind === "connector") parts.push("[Connection card — reconnect in Settings]");
  if (message.kind === "secret") parts.push("[Secret request — not restored]");
  if (message.kind === "signin") parts.push("[Sign-in request — not restored]");
  if (message.routineRun) parts.push(`[Routine: ${message.routineRun.routineName} — ${message.routineRun.status}]`, message.routineRun.summary ?? "", message.routineRun.error ?? "");
  const goalPart = parts.length;
  if (message.goalRun) parts.push(`[Goal: ${message.goalRun.status}]`, message.goalRun.goal, message.goalRun.detail ?? "");
  if (message.kind === "screen" || message.attachments?.length) parts.push("[Image or attachment — file not included in this backup]");
  const text = parts.filter(Boolean).join("\n");
  if (!message.goalRun) return { text, ...restoredGoalWords({ ...message, text }) };
  const before = parts.slice(0, goalPart).filter(Boolean).join("\n");
  const after = parts.slice(goalPart + 1).filter(Boolean).join("\n");
  return exportedGoalWords(message, text, before ? `${before}\n` : "", after ? `\n${after}` : "");
}

function carriedWork(work: BackupUnit["work"], carried: ReadonlySet<string>): Pick<BackupUnit, "work"> {
  if (!work) return {};
  const { botKey, pick } = work;
  const types = (work.types ?? []).map((one) => ({ ...one, botKeys: one.botKeys.filter((key) => carried.has(key)) })).filter((one) => one.botKeys.length > 0);
  const kept = { ...(botKey !== undefined && carried.has(botKey) ? { botKey } : {}), ...(pick ? { pick } : {}), ...(types.length ? { types } : {}) };
  return Object.keys(kept).length ? { work: kept } : {};
}

/** `shown`: on a Team Cloud someone else's private chat is never in the exporting person's backup. Security: a bot they
 * may not edit (`access.edits`) stays out whole: its instructions and limits are not theirs to read. `access.sees` is who
 * they are told is missing. */
export function createTeamBackup(store: Store, routines: Routine[], name: string, shown: (threadId: string) => boolean = () => true, effective: (bot: BotRecord) => BotRecord = (bot) => bot, ways?: { webhooks: readonly WebhookTrigger[]; apps: readonly AppTrigger[] }, structure?: BackupStructure | null, access: { sees(botId: string): boolean; edits(botId: string): boolean; beside?: LimitsBeside; floors?(botId: string): boolean } = { sees: () => true, edits: () => true }): TeamBackup {
  const warnings: string[] = [];
  const history = (record: BotRecord | GroupRecord): BackupTask[] => {
    const tasks = record.tasks?.length ? record.tasks : [{ threadId: record.threadId, title: "Conversation", createdAt: record.createdAt }];
    return tasks.filter((task) => shown(task.threadId)).map((task) => ({
      key: task.threadId, title: task.title, createdAt: task.createdAt,
      approvalMode: "modelSelection" in record ? threadLevelOf(record, task) : undefined,
      titleFromFirstMessage: "titleFromFirstMessage" in task && task.titleFromFirstMessage || undefined,
      titleMode: "titleMode" in task ? task.titleMode : undefined,
      outside: "outside" in task && task.outside || undefined,
      openedBy: "openedBy" in task && task.openedBy
        ? { botId: task.openedBy.botId, name: task.openedBy.name, at: task.openedBy.at,
            ...(task.openedBy.kind && task.openedBy.kind !== "channel" && task.openedBy.kind !== "contact" && task.openedBy.kind !== "link" ? { kind: task.openedBy.kind } : {}) }
        : undefined,
      closedBy: "closedBy" in task && task.closedBy && "botId" in task.closedBy
        ? { botId: task.closedBy.botId, name: task.closedBy.name, at: task.closedBy.at }
        : undefined,
      pinned: task.pinned === true ? true : undefined,
      turnTimeoutMinutes: "turnTimeoutMinutes" in task && typeof task.turnTimeoutMinutes === "number"
        ? task.turnTimeoutMinutes
        : undefined,
      activeLeafId: store.activeLeaf(task.threadId),
      messages: store.messagesFor(task.threadId).map((message) => ({
        id: message.id, role: message.role, ...messageText(message), at: message.at,
        parentId: message.parentId ?? null, replyToId: message.replyToId,
        from: message.from, peerPost: message.peerPost, ...(message.serverCard ? { serverCard: true as const } : {}),
      })),
    }));
  };
  // A bot none of whose conversations the exporter may read (another member's own DmzBot) is not theirs to export.
  const histories = new Map(store.bots.map((bot) => [bot.id, history(bot)]));
  const readable = store.bots.filter((bot) => histories.get(bot.id)!.length > 0), exported = readable.filter((bot) => access.edits(bot.id));
  if (!exported.length) throw new Error("A backup holds only bots you may edit and have a conversation with, and there is none.");
  const unread = store.bots.filter((bot) => histories.get(bot.id)!.length === 0 && access.sees(bot.id)).length, locked = readable.length - exported.length;
  if (locked) warnings.push(`${locked} bot(s) are not included because you may not edit them.`);
  if (unread) warnings.push(`${unread} bot(s) are not included because none of their conversations is yours to read.`);
  const beside = new Map(exported.map((bot) => [bot.id, access.beside?.read(bot.id)])), capsHidden = [...beside.values()].filter((one) => one?.capHidden).length;
  if (capsHidden) warnings.push(`${capsHidden} bot(s) have a usage cap you may not see. It is not in this file, so they will come back paused.`);
  const botIds = new Set(exported.map((bot) => bot.id));
  const unreadRooms = new Set<string>();
  const groups = store.groups.flatMap((group) => {
    const tasks = history(group);
    // Security: a room none of whose conversations the exporter may read stays out whole, its name and bulletin too.
    if (!tasks.length) {
      unreadRooms.add(group.id);
      return [];
    }
    const memberIds = group.memberIds.filter((id) => botIds.has(id));
    if (group.memberIds.some((id) => !store.bot(id))) warnings.push(`Room “${group.name}” contains deleted bots. Its conversation is included with the remaining members.`);
    return {
      key: group.id, name: group.name, dm: Boolean(group.dm) && memberIds.length === 2,
      bulletin: group.bulletin, memberIds,
      defaultResponder: group.defaultResponder.kind === "member" && !memberIds.includes(group.defaultResponder.botId)
        ? { kind: "mentions" as const }
        : group.defaultResponder.kind === "auto" && group.defaultResponder.fallbackBotId && !memberIds.includes(group.defaultResponder.fallbackBotId)
          ? { kind: "auto" as const } : group.defaultResponder,
      activeTask: tasks.some((task) => task.key === group.threadId) ? group.threadId : tasks[0]!.key,
      tasks: tasks.map((task, index) =>
        group.dm && index === 0 && typeof group.turnTimeoutMinutes === "number"
          ? { ...task, turnTimeoutMinutes: group.turnTimeoutMinutes }
          : task,
      ),
    };
  });
  // Of a bot or room that is here and not in this file, only how many: whoever exports may not see their names.
  let elsewhere = 0;
  // Security: what points to a room left out as unreadable is neither counted nor named.
  const leftWithRoom = (one: { groupId?: string }) => Boolean(one.groupId && unreadRooms.has(one.groupId));
  const validRoutines = routines.filter((routine) => {
    if (leftWithRoom(routine)) return false;
    const room = groups.find((group) => group.key === routine.groupId);
    const valid = botIds.has(routine.botId) && (routine.target !== "room-goal" || !routine.groupId || (room && !room.dm && room.memberIds.includes(routine.botId)));
    if (!valid && store.bot(routine.botId) && (!routine.groupId || store.groups.some((one) => one.id === routine.groupId))) elsewhere++;
    else if (!valid) warnings.push(`Routine “${routine.name}” is not included because its bot, room or coordinator was deleted.`);
    return valid;
  });
  const automations = exportAutomations((ways?.webhooks ?? []).filter((one) => !leftWithRoom(one)), ways?.apps ?? [], botIds, new Set(groups.map((group) => group.key)));
  if (automations.elsewhere) warnings.push(`${automations.elsewhere} webhook(s) or app event(s) are not included because their bot or room is not in this backup.`);
  if (automations.webhooks || automations.appEvents) warnings.push(TEAM_BACKUP_WAYS_IN);
  const tree = structure?.read();
  if (!tree && exported.some((bot) => bot.unitId)) warnings.push(TEAM_BACKUP_GROUPS_LEFT_OUT);
  if (tree?.withheld) warnings.push(`${tree.withheld} group(s) go without their context and defaults: you do not manage them.`);
  const unitKeys = new Set(tree?.units.map((unit) => unit.key));
  if (elsewhere) warnings.push(`${elsewhere} routine(s) are not included because their bot or room is not in this backup: its conversations are not yours to read, or the bot is not yours to edit.`);
  const document = parseTeamBackup({
    format: "dmzbot.backup", version: 1, name, exportedAt: Date.now(),
    warnings, ...(locked + unread ? { botsLeftOut: locked + unread } : {}),
    bots: exported.map((bot) => ({
      key: bot.id, name: bot.name, title: bot.title, description: bot.description, soul: bot.soul,
      color: bot.color,
      ...(bot.avatarId ? { avatarId: bot.avatarId } : {}),
      mascotExpression: bot.mascotExpression ?? undefined, mascotBody: bot.mascotBody ?? undefined,
      mascotFaceColor: bot.mascotFaceColor ?? undefined, mascotBodyColor: bot.mascotBodyColor ?? undefined, mascotMaterial: bot.mascotMaterial ?? undefined,
      hidden: Boolean(bot.hidden), playbooks: bot.playbooks ?? [],
      // Grants travel so the team's shape survives, but the import still lands every bot grant-less.
      ...(bot.connectorTools ? { connectorTools: structuredClone(bot.connectorTools) } : {}),
      // What it goes without travels; the profile that says so is this installation's.
      ...limitsOf(effective(bot)),
      ...((listed) => (listed.length ? { connections: listed } : {}))(connectionsOf(bot)),
      ...(bot.browser === false ? { browser: false as const } : {}), ...(bot.computer === "off" ? { computer: "off" as const } : {}),
      // Security: which limits its manager put is for who manages it; without them a restored bot would lose that hold.
      ...(bot.managerLimits && access.floors?.(bot.id) ? { managerLimits: floorWithoutProfile(bot.managerLimits, effective) } : {}),
      ...(({ capHidden: _hidden, ...kept }) => kept)(beside.get(bot.id) ?? {}),
      memory: memoryFor(bot.id),
      ...(bot.unitId && unitKeys.has(bot.unitId) ? { unitKey: bot.unitId, ...(bot.unitSubgroups ? { unitSubgroups: true as const } : {}) } : {}),
      // Someone else's private chat selected: the backup opens on the first conversation it carries instead.
      ...((tasks) => ({ activeTask: tasks.some((task) => task.key === bot.threadId) ? bot.threadId : tasks[0]?.key ?? bot.threadId, tasks }))(histories.get(bot.id)!),
    })),
    groups,
    // A coordinator the exporter's file does not carry stays behind, and so does a bot named for a group's work.
    ...(tree ? { units: tree.units.map(({ coordinatorKey, work, ...unit }) => ({ ...unit, ...carriedWork(work, botIds), ...(coordinatorKey && botIds.has(coordinatorKey) ? { coordinatorKey } : {}) })) } : {}),
    webhooks: automations.webhooks, appEvents: automations.appEvents,
    // A routine's `accounts` name this installation's connected accounts, so a backup leaves them out.
    routines: validRoutines.map((routine) => ({
      name: routine.name, prompt: routine.prompt, target: routine.target, botId: routine.botId,
      ...((kept) => (kept && kept.length > 1 ? { botIds: kept } : {}))(routine.botIds?.filter((botId) => botIds.has(botId))),
      groupId: routine.groupId, runOn: routine.runOn, schedule: routine.schedule,
      durationMinutes: routine.durationMinutes, timeoutMinutes: routine.timeoutMinutes,
      ...(routine.checks ? { checks: routine.checks } : {}), ...(routine.access ? { access: routine.access } : {}), ...(routine.deliver ? { deliver: routine.deliver } : {}),
      // Without its script a script routine would start the AI on every tick.
      ...(routine.script ? { script: { code: routine.script.code, ...(routine.script.args === undefined ? {} : { args: routine.script.args }) } } : {}),
      ...(routine.createdBy ? { createdBy: routine.createdBy } : {}),
      ...(routine.unconfirmed ? { unconfirmed: true as const } : {}),
    })),
  });
  if (Buffer.byteLength(JSON.stringify(document)) > MAX_TEAM_BACKUP_BYTES) {
    throw new Error("This backup exceeds the 50 MB portable-backup limit. Nothing was exported or changed.");
  }
  return document;
}

/** What restoring `input` would give each bot back, and what it would be missing. Security: it writes nothing, and restoring
 * asks it all again. */
export function previewTeamBackup(store: Pick<Store, "bots">, input: unknown, restoring: Restoring, { createdBy }: { createdBy?: string } = {}): { name: string; bots: Reconnected[] } {
  const backup = parseTeamBackup(input), taken = new Set(store.bots.map((bot) => bot.name.trim().toLowerCase()));
  return { name: backup.name, bots: backup.bots.map((source) => {
    const { connected, missing } = restoredStart(source, createdBy ? { createdBy } : {}, restoring);
    return { name: takeImportName(source.name, taken), connected, missing };
  }) };
}

/** Always additive: rollback owns only the fresh records and cannot touch an existing bot or chat. */
export function importTeamBackup(store: Store, routines: RoutineManager, input: unknown, selection: ModelSelection, options: { restoring?: Restoring; beside?: LimitsBeside; visibility?: BotVisibility; createdBy?: string; author?: Editor; awaiting?(routines: readonly Routine[]): void; structure?: BackupStructure | null } = {}) {
  const backup = parseTeamBackup(input);
  const bots: BotRecord[] = [], made: string[] = [];
  const reconnected: (Reconnected & { bot: string })[] = [];
  const groups: GroupRecord[] = [];
  const createdRoutines: Routine[] = [];
  const existingBotIds = new Set(store.bots.map((bot) => bot.id));
  const existingGroupIds = new Set(store.groups.map((group) => group.id));
  const botIds = new Map<string, string>();
  const groupIds = new Map<string, string>();
  const takenNames = new Set(store.bots.map((bot) => bot.name.trim().toLowerCase()));
  const takenGroups = new Set(store.groups.map((group) => group.name.trim().toLowerCase()));
  const restore = (task: BackupTask, threadId: string) => {
    const ids = new Map(task.messages.map((message) => [message.id, newId()]));
    const messages: Message[] = task.messages.map((message) => ({
      id: ids.get(message.id)!, kind: "text", role: message.role, text: message.text, at: message.at,
      ...(message.from && !botIds.has(message.from.botId) ? {} : restoredGoalWords(message)),
      parentId: message.parentId ? ids.get(message.parentId)! : null,
      replyToId: message.replyToId ? ids.get(message.replyToId) : undefined,
      // A removed sender keeps its name in the text, never a link to an unrelated local bot with a colliding key.
      ...(message.from && botIds.has(message.from.botId)
        ? { from: { ...message.from, botId: botIds.get(message.from.botId)! } }
        : message.from ? { text: `${message.from.name}:\n${message.text}` } : {}),
      peerPost: message.peerPost,
      ...(message.serverCard && message.role === "bot" ? { serverCard: true as const } : {}),
    }));
    store.importTranscript(threadId, messages, task.activeLeafId ? ids.get(task.activeLeafId)! : null);
  };
  try {
    // Allocate all bot IDs before remapping any conversation participants.
    for (const source of backup.bots) {
      const bot = store.createBot({
        name: takeImportName(source.name, takenNames), title: source.title, description: source.description, soul: source.soul,
        color: source.color, mascotExpression: source.mascotExpression,
        avatarId: resolveAvatarId(source.avatarId, source.mascotBody),
        mascotBody: botBodyId(source.mascotBody),
        mascotFaceColor: source.mascotFaceColor, mascotBodyColor: source.mascotBodyColor, mascotMaterial: source.mascotMaterial,
        modelSelection: selection,
        // who may see the imported team is the importing admin's choice
        ...(options.visibility ? { visibility: options.visibility } : {}),
        ...(options.createdBy ? { createdBy: options.createdBy } : {}),
        // Limited before its first save: it is never on disk with more than the original had.
      }, { seedMessages: false, settle: ({ id }) => {
        made.push(id);
        options.beside?.write(id, source);
        const start = restoredStart(source, store.bot(id)!, options.restoring);
        store.patchBot(id, { ...start.patch, hidden: source.hidden, playbooks: source.playbooks });
        if (start.missing.length) options.restoring!.open(id, start.missing.map(({ item }) => item));
        if (options.restoring) reconnected.push({ bot: id, name: store.bot(id)!.name, connected: start.connected, missing: start.missing });
      } });
      bots.push(bot);
      botIds.set(source.key, bot.id);
      if (source.memory) restoreMemory(bot.id, source.memory);
    }
    for (const source of backup.bots) {
      const bot = store.bot(botIds.get(source.key)!)!;
      const tasks = source.tasks.map((task, i): TaskRecord => {
        const record: TaskRecord = {
          threadId: i === 0 ? bot.threadId : newId(), title: task.title, createdAt: task.createdAt, resumeCursors: {},
          activity: "idle" as const, busy: false, unread: false,
          ...(task.titleFromFirstMessage ? { titleFromFirstMessage: true } : {}), ...(task.titleMode ? { titleMode: task.titleMode } : {}), ...(task.outside ? { outside: true } : {}),
        };
        if (task.approvalMode) Object.assign(record, restoredLevel(task.approvalMode));
        const opener = task.openedBy && botIds.get(task.openedBy.botId);
        if (task.openedBy && opener) record.openedBy = { botId: opener, name: task.openedBy.name, at: task.openedBy.at, ...(task.openedBy.kind ? { kind: task.openedBy.kind } : {}) };
        const closer = task.closedBy && botIds.get(task.closedBy.botId);
        if (task.closedBy && closer) record.closedBy = { botId: closer, name: task.closedBy.name, at: task.closedBy.at };
        if (task.pinned === true) record.pinned = true;
        const newest = task.messages.reduce((max, message) => Math.max(max, message.at), task.createdAt);
        record.updatedAt = newest;
        return record;
      });
      // Own the task IDs before writing transcripts, so rollback also removes partial history.
      store.patchBot(bot.id, { tasks, threadId: tasks[source.tasks.findIndex((task) => task.key === source.activeTask)].threadId });
      source.tasks.forEach((task, i) => restore(task, tasks[i].threadId));
    }
    for (const source of backup.groups) {
      const group = store.createGroup(takeImportName(source.name, takenGroups), source.memberIds.map((id) => botIds.get(id)!), source.dm);
      groups.push(group);
      groupIds.set(source.key, group.id);
      const responder = source.defaultResponder;
      store.patchGroup(group.id, {
        bulletin: source.bulletin,
        setupCompletedAt: Date.now(),
        ...(source.dm && source.tasks[0]?.turnTimeoutMinutes != null
          ? { turnTimeoutMinutes: source.tasks[0].turnTimeoutMinutes }
          : {}),
        defaultResponder:
        responder.kind === "member" ? { kind: "member", botId: botIds.get(responder.botId)! }
          : responder.kind === "auto" ? { kind: "auto", ...(responder.fallbackBotId ? { fallbackBotId: botIds.get(responder.fallbackBotId)! } : {}) }
            : responder });
      const threads = source.tasks.map((task, i) => {
        if (i === 0) {
          if (!source.dm) store.patchGroupTask(group.id, group.threadId, { title: task.title });
          return group.threadId;
        }
        return store.createGroupTask(group.id, task.title, false)!.threadId;
      });
      source.tasks.forEach((task, i) => restore(task, threads[i]));
      if (!source.dm) {
        group.tasks = source.tasks.map((task, i) => ({
          threadId: threads[i], title: task.title, createdAt: task.createdAt,
          updatedAt: task.messages.reduce((max, message) => Math.max(max, message.at), task.createdAt),
          ...(task.pinned === true ? { pinned: true as const } : {}),
          ...(task.titleFromFirstMessage ? { titleFromFirstMessage: true } : {}), ...(task.titleMode ? { titleMode: task.titleMode } : {}),
          ...(task.turnTimeoutMinutes != null ? { turnTimeoutMinutes: task.turnTimeoutMinutes } : {}),
        }));
        store.switchGroupTask(group.id, threads[source.tasks.findIndex((task) => task.key === source.activeTask)]);
      }
    }
    const held: string[] = [];
    for (const { createdBy, unconfirmed, ...source } of backup.routines) {
      // Security: the file can name anyone, so another person's comes back off, and only they turn it on or run it.
      const theirs = options.author && createdBy !== options.author.person ? savedAuthor(createdBy) : undefined;
      const by = theirs ? { person: theirs } : options.author;
      const routine = routines.create({ ...source, botId: botIds.get(source.botId)!, botIds: source.botIds?.map((botId) => botIds.get(botId)!),
        groupId: source.target === "room-goal" && source.groupId ? groupIds.get(source.groupId) : undefined, enabled: false }, undefined, by && unconfirmed ? { ...by, unconfirmed } : by);
      createdRoutines.push(routine);
      if (theirs) {
        routines.pauseForAuthority(routine.id, "awaiting-author");
        held.push(routine.id);
      }
    }
    const restored = new Map(routines.listRoutines().map((routine) => [routine.id, routine]));
    createdRoutines.splice(0, createdRoutines.length, ...createdRoutines.map((routine) => restored.get(routine.id) ?? routine));
    if (held.length) options.awaiting?.(createdRoutines.filter((routine) => held.includes(routine.id)));
    // Last, so that a refusal here takes back everything made above.
    const warnings: string[] = [];
    const silent = options.beside ? backup.bots.filter((bot) => bot.paused === undefined).length : 0;
    if (silent) warnings.push(`${silent} bot(s) came back paused: the file does not say whether they were paused or had a usage cap. Check them, then resume them.`);
    if (backup.units?.length) {
      if (!options.structure) warnings.push(TEAM_BACKUP_GROUPS_NOT_RESTORED);
      else {
        const answersFor = options.structure.write(backup.units, backup.bots.map((bot) => ({ id: botIds.get(bot.key)!, key: bot.key, unitKey: bot.unitKey, unitSubgroups: bot.unitSubgroups })));
        if (answersFor) warnings.push(`You are now responsible for ${answersFor} restored group(s) that have bots. You can change that in the groups.`);
      }
    }
    return { name: backup.name, bots: bots.map((bot) => store.bot(bot.id)!), groups, routines: createdRoutines, warnings, reconnected };
  } catch (error) {
    for (const routine of createdRoutines) routines.remove(routine.id);
    // createBot/createGroup can throw after persisting, so every fresh ID is swept.
    for (const group of store.groups) if (!existingGroupIds.has(group.id)) store.deleteGroup(group.id);
    for (const bot of store.bots) if (!existingBotIds.has(bot.id)) store.deleteBot(bot.id);
    for (const id of made) options.beside?.forget(id);
    throw error;
  }
}
