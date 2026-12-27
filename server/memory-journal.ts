// Kept outside the workspace on purpose: an audit trail the audited bot can rewrite is not an audit trail.
// A journal write must never fail the change it records.
import { randomUUID } from "node:crypto";
import { closeSync, existsSync, fstatSync, mkdirSync, openSync, readFileSync, readSync, statSync } from "node:fs";
import { appendFile } from "node:fs/promises";
import { join } from "node:path";

import { writeFileAtomic } from "./atomic.ts";
import { audienceRoom, layerAudience } from "./audience.ts";
import { DATA_DIR } from "./config.ts";
import {
  MEMORY_INDEX,
  MemoryStoreError,
  type MemoryDoc,
  deleteMemoryDoc,
  hashMemoryText,
  readMemoryDoc,
  writeMemoryDoc,
} from "./memory-store.ts";
import { redactSecretsInText } from "./redact.ts";
import { memoryFilesOnDisk, readMemoryText, workspaceDir } from "./workspace.ts";
import { isForgotten } from "./profile-learned.ts";

export type MemoryActor = "bot" | "person" | "import" | "upkeep";
export type MemoryChangeKind = "created" | "edited" | "deleted";

export interface MemoryJournalEntry {
  id: string;
  at: number;
  botId: string;
  path: string;
  actor: MemoryActor;
  via: string;
  threadId?: string;
  /** Who asked for this write to a room's memory (room-memory.ts): a person's key. */
  by?: string;
  kind: MemoryChangeKind;
  beforeHash: string | null;
  afterHash: string | null;
  before: string | null;
  diff: string;
  added: number;
  removed: number;
  canRevert: boolean;
  revertUnavailableReason?: string;
}

export const JOURNAL_DIR = join(DATA_DIR, "memory-journal");
export const DIFF_CAP = 8_000;
export const BEFORE_CAP = 512 * 1024;
const MAX_JOURNAL_READ_BYTES = 8 * 1024 * 1024;
/** Past this size the oldest rows go: they sit outside the read window already, so nothing reachable is lost. */
export const JOURNAL_MAX_BYTES = 32 * 1024 * 1024;
const MAX_ROWS = 500;
const LCS_CELL_CAP = 4_000_000;
const CONTEXT = 2;

export function journalFile(botId: string): string {
  return join(JOURNAL_DIR, `${botId}.ndjson`);
}


type Op = { tag: " " | "-" | "+"; line: string };

function editScript(fullA: string[], fullB: string[]): Op[] {
  let shared = 0;
  while (shared < fullA.length && shared < fullB.length && fullA[shared] === fullB[shared]) shared++;
  const ops: Op[] = fullA.slice(0, shared).map((line) => ({ tag: " ", line }));
  const a = fullA.slice(shared);
  const b = fullB.slice(shared);
  if (a.length * b.length > LCS_CELL_CAP) {
    return [...ops, ...a.map((line) => ({ tag: "-" as const, line })), ...b.map((line) => ({ tag: "+" as const, line }))];
  }
  const rows = a.length + 1;
  const cols = b.length + 1;
  const table = new Uint32Array(rows * cols);
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      table[i * cols + j] = a[i] === b[j]
        ? table[(i + 1) * cols + j + 1] + 1
        : Math.max(table[(i + 1) * cols + j], table[i * cols + j + 1]);
    }
  }
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      ops.push({ tag: " ", line: a[i] });
      i++;
      j++;
    } else if (table[(i + 1) * cols + j] >= table[i * cols + j + 1]) {
      ops.push({ tag: "-", line: a[i++] });
    } else {
      ops.push({ tag: "+", line: b[j++] });
    }
  }
  while (i < a.length) ops.push({ tag: "-", line: a[i++] });
  while (j < b.length) ops.push({ tag: "+", line: b[j++] });
  return ops;
}

function splitLines(text: string): string[] {
  if (text === "") return [];
  const lines = text.split("\n");
  if (lines[lines.length - 1] === "") lines.pop();
  return lines;
}

export interface UnifiedDiff {
  text: string;
  added: number;
  removed: number;
  truncated: boolean;
}

export function unifiedDiff(before: string, after: string, path: string, cap = DIFF_CAP): UnifiedDiff {
  if (before === after) return { text: "", added: 0, removed: 0, truncated: false };
  const ops = editScript(splitLines(before), splitLines(after));
  let added = 0;
  let removed = 0;
  for (const op of ops) {
    if (op.tag === "+") added++;
    else if (op.tag === "-") removed++;
  }
  const changes: number[] = [];
  ops.forEach((op, k) => {
    if (op.tag !== " ") changes.push(k);
  });
  const hunks: Array<{ start: number; end: number }> = [];
  let index = 0;
  while (index < changes.length) {
    let lastChange = changes[index];
    let next = index + 1;
    while (next < changes.length && changes[next] - lastChange <= CONTEXT * 2 + 1) lastChange = changes[next++];
    hunks.push({ start: Math.max(0, changes[index] - CONTEXT), end: Math.min(ops.length - 1, lastChange + CONTEXT) });
    index = next;
  }
  const lines: string[] = [`--- a/${path}`, `+++ b/${path}`];
  let oldLine = 1;
  let newLine = 1;
  let cursor = 0;
  for (const hunk of hunks) {
    for (; cursor < hunk.start; cursor++) {
      if (ops[cursor].tag !== "+") oldLine++;
      if (ops[cursor].tag !== "-") newLine++;
    }
    const slice = ops.slice(hunk.start, hunk.end + 1);
    const oldCount = slice.filter((op) => op.tag !== "+").length;
    const newCount = slice.filter((op) => op.tag !== "-").length;
    // an empty side is conventionally anchored on the line before it
    lines.push(`@@ -${oldCount ? oldLine : oldLine - 1},${oldCount} +${newCount ? newLine : newLine - 1},${newCount} @@`);
    for (const op of slice) lines.push(`${op.tag}${op.line}`);
    for (; cursor <= hunk.end; cursor++) {
      if (ops[cursor].tag !== "+") oldLine++;
      if (ops[cursor].tag !== "-") newLine++;
    }
  }
  let text = lines.join("\n");
  let truncated = false;
  if (text.length > cap) {
    text = `${text.slice(0, cap)}\n… (diff cut here)`;
    truncated = true;
  }
  return { text, added, removed, truncated };
}

/** Drops the oldest rows once the file passes `maxBytes`, keeping the newest rows the read window can still reach. */
export function trimMemoryJournal(botId: string, maxBytes = JOURNAL_MAX_BYTES): boolean {
  const file = journalFile(botId);
  let size: number;
  try { size = statSync(file).size; } catch { return false; }
  if (size <= maxBytes) return false;
  const keep = Math.min(MAX_JOURNAL_READ_BYTES, maxBytes);
  let text: string;
  try {
    const fd = openSync(file, "r");
    try {
      const offset = Math.max(0, size - keep);
      const buffer = Buffer.alloc(size - offset);
      let length = 0;
      while (length < buffer.length) {
        const count = readSync(fd, buffer, length, buffer.length - length, offset + length);
        if (!count) break;
        length += count;
      }
      text = buffer.subarray(0, length).toString("utf8");
    } finally { closeSync(fd); }
  } catch { return false; }
  // The first line of a tail read is usually cut mid-row; everything after it is a whole record.
  const firstBreak = text.indexOf("\n");
  const kept = firstBreak >= 0 ? text.slice(firstBreak + 1) : "";
  // No whole record fits in the window: the newest one alone is past the cap, so keeping any of it would leave the
  // journal unbounded. Emptying the file is the only bounded state. Retention is best-effort: a failed write leaves
  // the journal as it was and says so.
  try {
    writeFileAtomic(file, kept.trim() ? kept : "", { mode: 0o600 });
  } catch {
    return false;
  }
  return true;
}

const writeQueues = new Map<string, Promise<void>>();

function enqueue(botId: string, entry: MemoryJournalEntry): void {
  const previous = writeQueues.get(botId) ?? Promise.resolve();
  const queued = previous
    .then(async () => {
      mkdirSync(JOURNAL_DIR, { recursive: true, mode: 0o700 });
      await appendFile(journalFile(botId), `${JSON.stringify(entry)}\n`, { mode: 0o600 });
      trimMemoryJournal(botId);
    })
    .catch((error: unknown) => {
      console.error(`memory-journal: could not append for ${botId}:`, error instanceof Error ? error.message : error);
    });
  writeQueues.set(botId, queued);
  void queued.finally(() => {
    if (writeQueues.get(botId) === queued) writeQueues.delete(botId);
  });
}

/** Whether a change to this memory is recorded but its row has not reached the disk yet. */
export function memoryJournalPending(botId: string): boolean {
  return writeQueues.has(botId);
}

export async function flushMemoryJournal(botId: string): Promise<void> {
  await writeQueues.get(botId);
}

export async function flushAllMemoryJournals(): Promise<void> {
  await Promise.allSettled(writeQueues.values());
}

function isEntry(value: unknown): value is MemoryJournalEntry {
  if (typeof value !== "object" || value === null) return false;
  // SAFETY: shape probe on a parsed JSON line; the fields the panel keys on are checked below
  const row = value as Record<string, unknown>;
  return typeof row.id === "string" && typeof row.at === "number" && typeof row.path === "string" && typeof row.kind === "string";
}

/** Another server's changes to this bot's memory, by id, in time order among this server's own: they describe that
 * server's files, so none of them can be reverted here. How many were added. */
export async function adoptMemoryJournal(botId: string, entries: readonly MemoryJournalEntry[]): Promise<number> {
  await flushMemoryJournal(botId);
  const held = readMemoryJournal(botId, MAX_ROWS);
  const ids = new Set(held.map((entry) => entry.id));
  const added = entries.filter((entry) => isEntry(entry) && !ids.has(entry.id)).map((entry): MemoryJournalEntry => ({ ...entry, botId, before: null, beforeHash: null, afterHash: null, canRevert: false,
    revertUnavailableReason: "This change was made on another computer, so it cannot be reverted here." }));
  if (!added.length) return 0;
  let kept = "";
  try { kept = readFileSync(journalFile(botId), "utf8"); } catch {}
  const rows = [...kept.split("\n").filter(Boolean), ...added.map((entry) => JSON.stringify(entry))];
  const at = (line: string) => { try { return Number((JSON.parse(line) as { at?: unknown }).at) || 0; } catch { return 0; } };
  mkdirSync(JOURNAL_DIR, { recursive: true, mode: 0o700 });
  writeFileAtomic(journalFile(botId), `${rows.map((line, index) => ({ line, index, at: at(line) })).sort((a, b) => a.at - b.at || a.index - b.index).map((row) => row.line).join("\n")}\n`, { mode: 0o600 });
  trimMemoryJournal(botId);
  return added.length;
}

export function readMemoryJournal(botId: string, limit = 50): MemoryJournalEntry[] {
  let text: string;
  let offset: number;
  try {
    const fd = openSync(journalFile(botId), "r");
    try {
      const size = fstatSync(fd).size;
      offset = Math.max(0, size - MAX_JOURNAL_READ_BYTES);
      const buffer = Buffer.alloc(size - offset);
      let length = 0;
      while (length < buffer.length) {
        const count = readSync(fd, buffer, length, buffer.length - length, offset + length);
        if (!count) break;
        length += count;
      }
      text = buffer.subarray(0, length).toString("utf8");
    } finally {
      closeSync(fd);
    }
  } catch {
    return [];
  }
  const rows: MemoryJournalEntry[] = [];
  const lines = text.split("\n");
  const maxRows = Math.min(MAX_ROWS, Math.max(1, limit));
  for (let index = lines.length - 1; index >= (offset > 0 ? 1 : 0) && rows.length < maxRows; index--) {
    const line = lines[index];
    if (!line) continue;
    try {
      const value: unknown = JSON.parse(line);
      if (isEntry(value)) rows.push(value);
    } catch {
    }
  }
  return rows;
}


export interface MemoryChangeInput {
  path: string;
  actor: MemoryActor;
  via: string;
  threadId?: string;
  by?: string;
  before: string | null;
  after: string | null;
  /** The server's own line about a turn, which the bot did not write. */
  housekeeping?: true;
}

let botChanged: ((entry: MemoryJournalEntry) => void) | null = null;

/** Hears each change a bot or its upkeep made, as it is entered (host/bot-authored.ts). */
export function onBotMemoryChange(listener: ((entry: MemoryJournalEntry) => void) | null): void {
  botChanged = listener;
}

const baselines = new Map<string, Map<string, string>>();
// Same trade as the search index: a same-size edit within the same millisecond of mtime is missed.
const baselineStats = new Map<string, Map<string, { mtimeMs: number; bytes: number }>>();

function baselineFor(botId: string): Map<string, string> {
  let baseline = baselines.get(botId);
  if (!baseline) {
    baseline = new Map();
    baselines.set(botId, baseline);
    lastSeen.set(botId, lastHashes(botId));
  }
  return baseline;
}

/** What each file was when an earlier run of this server last entered it, until this run has seen the file: its hash,
 * or null once deleted. */
const lastSeen = new Map<string, Map<string, string | null>>();

function lastHashes(botId: string): Map<string, string | null> {
  const newest = new Map<string, MemoryJournalEntry>();
  for (const row of readMemoryJournal(botId, MAX_ROWS)) if (!newest.has(row.path)) newest.set(row.path, row);
  const hashes = new Map<string, string | null>();
  // A row with neither hash was made elsewhere (moved or adopted), and tells nothing of the file here.
  for (const [path, row] of newest) if (row.afterHash || row.beforeHash) hashes.set(path, row.afterHash ?? null);
  return hashes;
}

function advanceBaseline(botId: string, path: string, after: string | null): void {
  const baseline = baselineFor(botId);
  lastSeen.get(botId)?.delete(path);
  if (after === null) baseline.delete(path);
  else baseline.set(path, after);
}

export function recordMemoryChange(botId: string, change: MemoryChangeInput): MemoryJournalEntry | null {
  const { before, after } = change;
  if (before === after) return null;
  advanceBaseline(botId, change.path, after);
  const kind: MemoryChangeKind = before === null ? "created" : after === null ? "deleted" : "edited";
  const diff = unifiedDiff(before ?? "", after ?? "", change.path);
  let keptBefore: string | null = null;
  let canRevert = true;
  let revertUnavailableReason: string | undefined;
  if (before !== null) {
    if (Buffer.byteLength(before, "utf8") > BEFORE_CAP) {
      canRevert = false;
      revertUnavailableReason = "The earlier version was too large to keep, so this change cannot be reverted.";
    } else {
      keptBefore = redactSecretsInText(before, botId);
      if (keptBefore !== before) {
        canRevert = false;
        revertUnavailableReason = "The earlier version contained sensitive text that was hidden, so it cannot be restored exactly.";
      }
    }
  }
  let entry: MemoryJournalEntry = {
    id: randomUUID(),
    at: Date.now(),
    botId,
    path: change.path,
    actor: change.actor,
    via: change.via,
    kind,
    beforeHash: before === null ? null : hashMemoryText(before),
    afterHash: after === null ? null : hashMemoryText(after),
    before: keptBefore,
    diff: redactSecretsInText(diff.text, botId),
    added: diff.added,
    removed: diff.removed,
    canRevert,
  };
  if (change.threadId) entry.threadId = change.threadId;
  if (change.by) entry.by = change.by;
  if (revertUnavailableReason) entry.revertUnavailableReason = revertUnavailableReason;
  // A row written after a forget, such as the turn's own diff, still starts from the text before it.
  if (holdsForgotten(botId, linesOnlyIn(before, after))) entry = withoutText(entry);
  enqueue(botId, entry);
  if (!change.housekeeping && (entry.actor === "bot" || entry.actor === "upkeep")) {
    try {
      botChanged?.(entry);
    } catch (error) {
      console.error(`memory-journal: could not report a change for ${botId}:`, error instanceof Error ? error.message : error);
    }
  }
  return entry;
}

const UNSEEN_REASON = "This change was made while the server was stopped, so the earlier version was not kept and it cannot be reverted.";

/** Enters what became of a file since an earlier run last saw it. Only that text's hash was kept, so a file that was
 * there has no diff and no way back. */
function recordUnseenChange(botId: string, path: string, beforeHash: string | null, after: string | null): void {
  const afterHash = after === null ? null : hashMemoryText(after);
  if (beforeHash === null) {
    recordMemoryChange(botId, { path, actor: "person", via: "disk", before: null, after });
    return;
  }
  advanceBaseline(botId, path, after);
  if (beforeHash === afterHash) return;
  enqueue(botId, {
    id: randomUUID(), at: Date.now(), botId, path, actor: "person", via: "disk", kind: after === null ? "deleted" : "edited",
    beforeHash, afterHash, before: null, diff: "", added: 0, removed: 0, canRevert: false, revertUnavailableReason: UNSEEN_REASON,
  });
}

const FORGOTTEN_REASON = "This change held something that was asked to be forgotten, so its text is gone and it cannot be reverted.";

const withoutText = (entry: MemoryJournalEntry): MemoryJournalEntry => ({ ...entry, before: null, diff: "", canRevert: false, revertUnavailableReason: FORGOTTEN_REASON });

// A journal and the list of what was forgotten belong to the same people.
const holdsForgotten = (botId: string, text: string): boolean => isForgotten(text, botId);

// Only what a change takes away, or undoing it would bring back, is checked: the rest of the document is there anyway,
// and checking costs a hash per word.
function linesOnlyIn(text: string | null, other: string | null): string {
  const kept = new Set((other ?? "").split("\n"));
  return (text ?? "").split("\n").filter((line) => !kept.has(line)).join("\n");
}

function currentText(botId: string, path: string): string | null {
  const doc = readMemoryDoc(botId, path);
  return doc.exists ? doc.text : null;
}

/** Takes the text out of every row of this journal that mentions what was just forgotten, rows still being appended too. */
export function scrubMemoryJournal(botId: string, mentions: (text: string) => boolean): void {
  const scrub = () => {
    let text: string;
    try {
      text = readFileSync(journalFile(botId), "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
      throw error;
    }
    let changed = false;
    const rows = text.split("\n").map((line) => {
      let row: unknown;
      try { row = JSON.parse(line); } catch { return line; }
      if (!isEntry(row) || !(mentions(row.before ?? "") || mentions(row.diff ?? ""))) return line;
      changed = true;
      return JSON.stringify(withoutText(row));
    });
    if (changed) writeFileAtomic(journalFile(botId), rows.join("\n"), { mode: 0o600 });
  };
  scrub();
  const pending = writeQueues.get(botId);
  if (!pending) return;
  const queued = pending.then(scrub).catch((error: unknown) => {
    console.error(`memory-journal: could not scrub for ${botId}:`, error instanceof Error ? error.message : error);
  });
  writeQueues.set(botId, queued);
  void queued.finally(() => {
    if (writeQueues.get(botId) === queued) writeQueues.delete(botId);
  });
}

export interface JournaledWriteOptions {
  actor: MemoryActor;
  via: string;
  threadId?: string;
  expectedHash?: string;
}

export function journalMemoryWrite(
  botId: string,
  path: string,
  text: string,
  opts: JournaledWriteOptions,
): { doc: MemoryDoc; entry: MemoryJournalEntry | null } {
  const result = writeMemoryDoc(botId, path, text, { expectedHash: opts.expectedHash });
  const entry = recordMemoryChange(botId, {
    path,
    actor: opts.actor,
    via: opts.via,
    threadId: opts.threadId,
    before: result.before,
    after: result.after,
  });
  return { doc: { path, text: result.after, hash: result.hash, exists: true }, entry };
}

export function journalMemoryDelete(botId: string, path: string, opts: Omit<JournaledWriteOptions, "expectedHash">): MemoryJournalEntry | null {
  const result = deleteMemoryDoc(botId, path);
  return recordMemoryChange(botId, { path, actor: opts.actor, via: opts.via, threadId: opts.threadId, before: result.before, after: null });
}

export type RevertResult =
  | { ok: true; entry: MemoryJournalEntry | null; doc: MemoryDoc }
  | { ok: false; status: number; error: string };

export function revertMemoryChange(botId: string, entryId: string, opts: { threadId?: string } = {}): RevertResult {
  const entry = readMemoryJournal(botId, MAX_ROWS).find((row) => row.id === entryId);
  if (!entry) return { ok: false, status: 404, error: "no such memory change" };
  if (!entry.canRevert) return { ok: false, status: 400, error: entry.revertUnavailableReason ?? "this change cannot be reverted" };
  if (holdsForgotten(botId, linesOnlyIn(entry.before, currentText(botId, entry.path)))) return { ok: false, status: 400, error: FORGOTTEN_REASON };
  try {
    if (entry.kind === "created") {
      if (entry.path === MEMORY_INDEX) {
        const written = journalMemoryWrite(botId, entry.path, "", { actor: "person", via: "revert", threadId: opts.threadId });
        return { ok: true, entry: written.entry, doc: written.doc };
      }
      const removed = journalMemoryDelete(botId, entry.path, { actor: "person", via: "revert", threadId: opts.threadId });
      return { ok: true, entry: removed, doc: { path: entry.path, text: "", hash: hashMemoryText(""), exists: false } };
    }
    const written = journalMemoryWrite(botId, entry.path, entry.before ?? "", { actor: "person", via: "revert", threadId: opts.threadId });
    return { ok: true, entry: written.entry, doc: written.doc };
  } catch (error) {
    if (error instanceof MemoryStoreError) return { ok: false, status: error.status, error: error.message };
    throw error;
  }
}


const turnBots = new Map<string, Set<string>>();

/** The other conversations with a turn open on this memory: what changes meanwhile may be any of theirs. */
const openElsewhere = (botId: string, threadId: string): string[] =>
  [...turnBots].filter(([thread, bots]) => thread !== threadId && bots.has(botId)).map(([thread]) => thread);

/** Whom a turn's changes are put down to: only on a room's memory, whose history turns the key into a name (a bot's own
 * history goes out as it is), and only when no other turn could have made them. */
const askerOf = (botId: string, threadId: string, by: string | null | undefined): string | undefined =>
  by && audienceRoom(layerAudience(botId)) !== null && !openElsewhere(botId, threadId).length ? by : undefined;

function statsFor(botId: string): Map<string, { mtimeMs: number; bytes: number }> {
  let stats = baselineStats.get(botId);
  if (!stats) {
    stats = new Map();
    baselineStats.set(botId, stats);
  }
  return stats;
}

function currentDocs(botId: string): Map<string, string> {
  const docs = new Map<string, string>();
  const stats = statsFor(botId);
  const baseline = baselines.get(botId);
  const seen = new Set<string>();
  for (const file of memoryFilesOnDisk(botId)) {
    seen.add(file.path);
    const mtimeMs = Math.trunc(file.mtimeMs);
    const cached = stats.get(file.path);
    const known = baseline?.get(file.path);
    if (cached && known !== undefined && cached.bytes === file.bytes && cached.mtimeMs === mtimeMs) {
      docs.set(file.path, known);
      continue;
    }
    let text: string;
    try {
      text = readMemoryText(join(workspaceDir(botId), file.path));
    } catch {
      if (known !== undefined) docs.set(file.path, known);
      continue;
    }
    docs.set(file.path, text);
    stats.set(file.path, { mtimeMs, bytes: file.bytes });
  }
  for (const path of stats.keys()) {
    if (!seen.has(path)) stats.delete(path);
  }
  return docs;
}

function reconcile(botId: string, actor: MemoryActor, via: string, threadId: string | undefined, unknownIsNew: boolean, by?: string): MemoryJournalEntry[] {
  const baseline = baselineFor(botId);
  const docs = currentDocs(botId);
  const rows: MemoryJournalEntry[] = [];
  const unseen = lastSeen.get(botId);
  for (const [path, hash] of unseen ?? []) {
    const text = docs.get(path) ?? null;
    // Still there but not readable now: compared once it is.
    if (text === null && hash !== null && existsSync(join(workspaceDir(botId), path))) continue;
    unseen!.delete(path);
    recordUnseenChange(botId, path, hash, text);
  }
  for (const [path, text] of docs) {
    const known = baseline.get(path);
    if (known === text) continue;
    if (known === undefined && !unknownIsNew) {
      baseline.set(path, text);
      continue;
    }
    const row = recordMemoryChange(botId, { path, actor, via, threadId, by, before: known ?? null, after: text });
    if (row) rows.push(row);
  }
  // deleting the current key mid-iteration is defined for a Map
  for (const path of baseline.keys()) {
    if (docs.has(path)) continue;
    const row = recordMemoryChange(botId, { path, actor, via, threadId, by, before: baseline.get(path) ?? null, after: null });
    if (row) rows.push(row);
  }
  return rows;
}

/** One request's write to a memory, entered as it happens and under who asked, whatever files it touched. What the turn
 * changed before it with a file tool is entered first, as a row of its own. */
export function journalRequest<T>(botId: string, threadId: string, by: string | undefined, write: () => T): T {
  const enter = (who: string | undefined, unknownIsNew: boolean) => {
    try {
      reconcile(botId, "bot", "turn", threadId, unknownIsNew, who);
    } catch (error) {
      console.error(`memory-journal: could not diff ${botId}:`, error instanceof Error ? error.message : error);
    }
  };
  enter(askerOf(botId, threadId, by), baselines.has(botId));
  const result = write();
  enter(by, true);
  return result;
}

export function beginMemoryTurn(botId: string, threadId: string): void {
  try {
    // This conversation too: a turn that was retired never reported its end, and what it wrote is still the bot's.
    const running = [...openElsewhere(botId, threadId), ...(turnBots.get(threadId)?.has(botId) ? [threadId] : [])];
    let bots = turnBots.get(threadId);
    if (!bots) {
      bots = new Set();
      turnBots.set(threadId, bots);
    }
    bots.add(botId);
    if (running.length) reconcile(botId, "bot", "turn", running.length === 1 ? running[0] : undefined, true);
    else reconcile(botId, "person", "disk", undefined, false);
  } catch (error) {
    console.error(`memory-journal: could not snapshot ${botId}:`, error instanceof Error ? error.message : error);
  }
}

/** `asker`: the person whose request the ended turn answered, and the one memory that turn wrote into. Another bot's
 * memory still open here is from a turn that was retired without its end, which somebody else may have asked for. */
export function endMemoryTurn(threadId: string, asker?: { layer: string; by: string | null }): MemoryJournalEntry[] {
  const bots = turnBots.get(threadId);
  if (!bots) return [];
  turnBots.delete(threadId);
  const rows: MemoryJournalEntry[] = [];
  for (const botId of bots) {
    try {
      rows.push(...reconcile(botId, "bot", "turn", threadId, true, askerOf(botId, threadId, asker?.layer === botId ? asker.by : null)));
    } catch (error) {
      console.error(`memory-journal: could not diff ${botId}:`, error instanceof Error ? error.message : error);
    }
  }
  return rows;
}

/** Lands after the turn's boundary diff, so without its own row the next turn would credit it to the person. */
export function journalTurnWrite<T>(botId: string, path: string, threadId: string, write: () => T): T {
  let before: string | null | undefined;
  try {
    const doc = readMemoryDoc(botId, path);
    before = doc.exists ? doc.text : null;
  } catch (error) {
    console.error(`memory-journal: could not read ${path} for ${botId}:`, error instanceof Error ? error.message : error);
  }
  const result = write();
  if (before === undefined) return result;
  try {
    const after = readMemoryDoc(botId, path);
    if (after.exists) recordMemoryChange(botId, { path, actor: "bot", via: "turn", threadId, before, after: after.text, housekeeping: true });
  } catch (error) {
    console.error(`memory-journal: could not record ${path} for ${botId}:`, error instanceof Error ? error.message : error);
  }
  return result;
}

export function resetMemoryJournalState(): void {
  baselines.clear();
  lastSeen.clear();
  baselineStats.clear();
  turnBots.clear();
}

export function forgetBotMemoryJournal(botId: string): void {
  baselines.delete(botId);
  lastSeen.delete(botId);
  baselineStats.delete(botId);
  for (const [threadId, bots] of turnBots) {
    if (!bots.delete(botId)) continue;
    if (bots.size === 0) turnBots.delete(threadId);
  }
}
