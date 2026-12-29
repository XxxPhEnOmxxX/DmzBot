// What a bot changes by itself in its own memory, skills and flows, written to the admin activity with the bot as its
// author (2026-12-27-82). What a person confirmed on a card is that person's and never comes here. A row says the bot,
// the tool, and the skill's name or the kind of memory: never a path, a text or the conversation. The memory journal keeps
// the content, for whoever reads that memory.
import { randomUUID } from "node:crypto";
import { join } from "node:path";

import { appendAdminAction } from "../admin-activity.ts";
import { audienceMember, audienceRoom, audienceSubject, baseBotId, layerAudience } from "../audience.ts";
import { beginMemoryTurn, onBotMemoryChange, type MemoryJournalEntry } from "../memory-journal.ts";
import { hashMemoryText } from "../memory-store.ts";
import { onSkillCurated } from "../skill-curator/state.ts";
import { memoryFilesOnDisk, readMemoryText, workspaceDir } from "../workspace.ts";

export type BotTool = "memory_update" | "memory_log" | "memory_file" | "memory_upkeep" | "skill_manage" | "skill_review" | "skill_curator" | "workflow_edit";
export type BotAction = "memory.update" | "skill.update" | "skill.archive" | "skill.restore" | "workflow.update";
export type MemoryLayer = "shared" | "room" | "person" | "key";

export interface BotChange {
  botId: string;
  /** Absent for background work of no conversation. */
  threadId?: string;
  tool: BotTool;
  action: BotAction;
  skill?: string;
  layer?: MemoryLayer;
}

export interface BotTurn {
  key: string;
  person: string | null;
  automation?: string;
}

export interface BotAuthoredDeps {
  dataDir: string;
  /** `personal`: a person's own DmzBot, whose changes no admin reads. */
  bot(id: string): { name: string; personal: boolean } | undefined;
  /** The conversation's latest turn (host/turn-actor.ts). */
  turn(threadId: string): BotTurn | null;
  room(threadId: string): boolean;
}

const MAX_TURNS = 20_000;
const MAX_STEPS = 2_000;
let deps: BotAuthoredDeps | null = null;
let reviewing = false;
/** Background work has no turn: what it changes in one go is one line. */
let batch: string | null = null;
/** The turn each conversation's memory was opened for: its files are compared once the next one may have begun. */
const opened = new Map<string, BotTurn | null>();
/** What the memory tools did to each file, from one content to the next, until the journal enters it. */
const steps = new Map<string, Map<string, string>>();

export function bindBotAuthored(next: BotAuthoredDeps | null): void {
  deps = next;
  opened.clear();
  steps.clear();
  onBotMemoryChange(next ? enteredInJournal : null);
  onSkillCurated(next ? ({ botId, name, to }) => recordBotChange({ botId, tool: "skill_curator", action: to === "archived" ? "skill.archive" : "skill.restore", skill: name }) : null);
}

const batchKey = (): string => {
  if (batch === null) {
    batch = randomUUID();
    setImmediate(() => { batch = null; });
  }
  return batch;
};

const layerKind = (layer: string): MemoryLayer => {
  const audience = layerAudience(layer);
  if (audienceRoom(audience) !== null) return "room";
  if (audienceMember(audience) !== null) return "person";
  return audienceSubject(audience) !== null ? "key" : "shared";
};

function write(change: BotChange, turnOf: (threadId: string) => BotTurn | null | undefined): void {
  try {
    const bot = deps?.bot(change.botId);
    if (!deps || !bot || bot.personal) return;
    const tool = change.tool === "skill_manage" && reviewing ? "skill_review" : change.tool;
    const background = tool === "skill_review" || tool === "memory_upkeep";
    // A room's review answers to several people's lines, so nobody is named for it.
    const turn = change.threadId === undefined || tool === "memory_upkeep" || (background && deps.room(change.threadId)) ? null : turnOf(change.threadId);
    const behind = turn?.automation ? { automation: turn.automation } : turn?.person ? { userId: turn.person } : null;
    appendAdminAction(deps.dataDir, {
      category: "bot", action: change.action, tool,
      ...(change.skill ? { target: { kind: "skill", name: change.skill } } : {}),
      ...(change.layer ? { layer: change.layer } : {}),
      run: background || !turn ? batchKey() : turn.key,
      actor: { kind: "bot", botId: change.botId, name: bot.name, ...(behind ? { for: behind } : {}) },
    });
  } catch (error) {
    console.warn(`bot activity: could not record ${change.action}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

/** Never throws: a line that can't be written leaves the change it tells of in place. */
export function recordBotChange(change: BotChange): void {
  write(change, (threadId) => deps?.turn(threadId));
}

/** Skill changes made inside are the background review's, not the turn's own skill_manage. */
export function asSkillReview<T>(work: () => T): T {
  const outer = reviewing;
  reviewing = true;
  try {
    return work();
  } finally {
    reviewing = outer;
  }
}

function hashes(layer: string): Map<string, string> {
  const found = new Map<string, string>();
  for (const { path } of memoryFilesOnDisk(layer)) {
    try {
      found.set(path, hashMemoryText(readMemoryText(join(workspaceDir(layer), path))));
    } catch {}
  }
  return found;
}

const fileKey = (layer: string, path: string) => `${layer}\n${path}`;

function noteSteps(layer: string, before: Map<string, string>, after: Map<string, string>): void {
  for (const path of new Set([...before.keys(), ...after.keys()])) {
    const from = before.get(path) ?? "", to = after.get(path) ?? "";
    if (from === to) continue;
    const key = fileKey(layer, path), known = steps.get(key) ?? new Map<string, string>();
    steps.set(key, known.set(from, to));
    if (steps.size > MAX_STEPS) steps.delete(steps.keys().next().value!);
  }
}

/** memory_update's or memory_log's write into `layer`, counted once it is saved. */
export function memoryTool<T extends { ok: boolean }>(turn: { botId: string; threadId: string }, layer: string, tool: "memory_update" | "memory_log", save: () => T, body?: { action?: unknown }): T {
  const before = deps ? hashes(layer) : null;
  const result = save();
  if (!before || !result.ok) return result;
  try {
    noteSteps(layer, before, hashes(layer));
  } catch {}
  // A preference goes to the person's own About me, whatever the conversation writes into.
  recordBotChange({ botId: turn.botId, threadId: turn.threadId, tool, action: "memory.update", layer: body?.action === "prefer" ? "person" : layerKind(layer) });
  return result;
}

/** Whether the memory tools alone took this file from one content to the other; what they did to it is spent. */
function byTools(entry: MemoryJournalEntry): boolean {
  const key = fileKey(entry.botId, entry.path), known = steps.get(key), to = entry.afterHash ?? "";
  steps.delete(key);
  let at = entry.beforeHash ?? "";
  for (let hops = known?.size ?? 0; hops > 0 && at !== to; hops--) {
    const next = known!.get(at);
    if (next === undefined) return false;
    at = next;
  }
  return at === to;
}

function enteredInJournal(entry: MemoryJournalEntry): void {
  const upkeep = entry.actor === "upkeep";
  if (byTools(entry) && !upkeep) return;
  write({ botId: baseBotId(entry.botId), threadId: entry.threadId, tool: upkeep ? "memory_upkeep" : "memory_file", action: "memory.update", layer: layerKind(entry.botId) },
    (threadId) => opened.get(threadId));
}

/** beginMemoryTurn, keeping whose turn it is for the files found changed when it ends. */
export function beginAuthoredTurn(layer: string, threadId: string): void {
  beginMemoryTurn(layer, threadId);
  opened.delete(threadId);
  opened.set(threadId, deps?.turn(threadId) ?? null);
  if (opened.size > MAX_TURNS) opened.delete(opened.keys().next().value!);
}

/** What upkeep added to a person's About me, which the memory journal does not keep. */
export function learnedAboutPerson(layer: string, added: number): number {
  if (added > 0) recordBotChange({ botId: baseBotId(layer), tool: "memory_upkeep", action: "memory.update", layer: "person" });
  return added;
}
