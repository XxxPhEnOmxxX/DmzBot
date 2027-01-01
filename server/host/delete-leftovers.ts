// Deleting a conversation, a room or a bot removes what it kept on disk outside its transcript: the files uploaded to the
// conversation, its box uploads folder, its own notes, a channel subject's memory layer, tables and engine home, the session files the engines wrote for it, and for a bot its checkpoints and
// the memory layers kept beside its own folder. A conversation's own folder (task-workspaces/<bot>/<thread>) holds
// files the bot made for the person, and stays when the conversation or the bot is deleted: only its package
// installs, and the conversation's full tool results, go (conversation-folder-cleanup.ts). The data tables only a deleted
// bot, room or subject could reach go too, once data/cleanup.ts is turned on. The copy Codex keeps in its own databases
// goes through codex-thread-delete.ts.
//
// Security: a file goes only when it is provably the deleted conversation's or bot's. An upload another conversation,
// a picture or a routine still names stays; an engine session a remaining conversation still resumes stays. Nothing is
// reached through a link: every folder between a root and what is removed must be a real folder, and a link found
// there is removed as a link, never what it points at. Nothing here throws into the delete, which has already happened.
import { lstatSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";

import type { AttachmentReferences } from "../attachment-references.ts";
import { type Audience, baseBotId, isLayerId, layerAudience, subjectAudience } from "../audience.ts";
import { createDataCleanup, type DataCleanupDeps } from "../data/cleanup.ts";
import { audienceHome } from "../engine-homes/layout.ts";
import { forgetBotMemoryJournal, journalFile } from "../memory-journal.ts";
import { type CodexCommand, createCodexThreadDelete } from "./codex-thread-delete.ts";
import { deleteBotMemoryFiles } from "../message-db.ts";
import { engineAccountDir } from "../engine-accounts.ts";

/** A file in attachments/, by its URL or by its path (as JSON escapes it) a sent document's tag carries. */
const ATTACHMENT = /attachments(?:\/|\\)+([A-Za-z0-9][\w.-]{0,200})/g;
const ID = /^[\w-]{1,128}$/;
const SESSION_ID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
const WHOLE_SESSION_ID = new RegExp(`^${SESSION_ID.source}$`, "i");
const MAX_LOG_BYTES = 64 * 1024 * 1024;
const MAX_NOTED = 5_000;
const MAX_DEPTH = 6;

/** Folder names as Claude Code 2.1 keeps a session's files: `projects/<folder>/<session>.jsonl` and its session
 * folder, and one entry named after the session in each of the others. */
const CLAUDE_SESSION_FOLDERS = ["file-history", "session-env", "todos", "debug"] as const;
/** Codex 0.16 keeps a session as `sessions/<year>/<month>/<day>/rollout-<time>-<session>.jsonl`. */
const CODEX_SESSION_FOLDERS = ["sessions", "archived_sessions"] as const;

export interface EngineSessionFolders {
  claude: readonly string[];
  codex: readonly string[];
  /** Pi names a session by its file's path, so its folders only say where such a file may be. */
  pi: readonly string[];
}

type Cursors = Record<string, unknown> | undefined;
type Folder = string | null | undefined;
type Change = { type: string; threadId?: string; botId?: string; groupId?: string };

export interface DeleteLeftoversDeps {
  dataDir: string;
  store: {
    readonly bots: ReadonlyArray<{ id: string; threadId?: string; resumeCursors?: Cursors; tasks?: ReadonlyArray<{ threadId: string; resumeCursors?: Cursors; cwd?: Folder }> }>;
    readonly groups?: ReadonlyArray<{ id?: string; threadId?: string; pinnedCwd?: Folder; tasks?: ReadonlyArray<{ threadId: string; pinnedCwd?: Folder }> }>;
    messagesFor(threadId: string): readonly unknown[];
    onChange(listener: (change: Change) => void): unknown;
    /** Set here: the store calls it before it tries to delete these conversations. */
    threadsGoing: (threadIds: readonly string[]) => void;
  };
  /** Which uploads no remaining message names: one pass over the transcripts for them all (attachment-references.ts). */
  references: Pick<AttachmentReferences, "removeUnreferenced">;
  /** Stored names something other than a transcript uses (pictures, routines' files, files on their way into a turn);
   * null while that cannot be read, and then no upload is removed. */
  keptAttachments(): ReadonlySet<string> | null;
  /** Removes these stored uploads, by name (attachments.ts deleteAttachments). */
  deleteAttachments(names: readonly string[]): void;
  engineFolders(): EngineSessionFolders;
  /** This server's Codex programs, which erase a deleted session from the databases Codex keeps of it. */
  codexClis?(): readonly CodexCommand[];
  layers: MemoryLayerRecords;
  /** What removing the data tables needs (data/cleanup.ts). */
  data?: Pick<DataCleanupDeps, "engine" | "sheets" | "env">;
  /** The lines of work (work-lines-host.ts). `forget`: the key whose things go with this conversation, null while others
   * have them; `leftBy`: the lines that had only what was handed on from that one; `has`: whether a line is there. Without them every conversation is a subject of its own. */
  lines?: { forget(threadId: string): string | null; has(line: string): boolean; leftBy?(line: string): string[]; botGone?(botId: string): void };
  /** Closes a memory layer's tables, before its folder goes. */
  closeData?(layer: string): Promise<void>;
  /** Gives the server back the sign-ins an engine renewed in an audience's home, before the home goes; it stays when this throws. */
  keepSignIns?(audience: Audience): void;
  /** Resolves once no git is running on the bot's checkpoints: Windows cannot remove a folder a process still has open. */
  checkpointsQuiet?(botId: string): Promise<void>;
  /** Closes a conversation's idle engines, which would go on working in its folder; called before the delete is tried. */
  closeEngines?(threadId: string): void;
  /** Runs `flush` once the delete under way has finished, so one pass covers every conversation it removed. */
  defer?(flush: () => void): void;
  /** What clears the deleted conversations' and bots' rebuildable trees and tool results, off the delete's own call. */
  folders?: { conversationsGone(threadIds: Iterable<string>, workedIn?: Iterable<string>): void; botGone(botId: string): void };
  warn?(line: string): void;
}

export interface MemoryLayerRecords {
  journalFile(layer: string): string;
  /** The layer's indexed notes and its journal's state in memory. */
  forget(layer: string): void;
}

/** The memory layers as the server keeps them: its notes index and the journal beside them. */
export const memoryLayerRecords: MemoryLayerRecords = {
  journalFile,
  forget(layer) {
    deleteBotMemoryFiles(layer);
    forgetBotMemoryJournal(layer);
  },
};

function entries(dir: string): string[] {
  try { return readdirSync(dir); } catch { return []; }
}

function realFolder(path: string): boolean {
  try { return lstatSync(path).isDirectory(); } catch { return false; }
}

function exists(path: string): boolean {
  try { lstatSync(path); return true; } catch { return false; }
}

/** Whether `path` is inside `root` with every folder between them a real folder. */
export function plainlyUnder(root: string, path: string): boolean {
  const rel = relative(resolve(root), resolve(path));
  if (!rel || rel.startsWith("..") || isAbsolute(rel)) return false;
  const parts = rel.split(sep);
  let at = resolve(root);
  for (const part of parts.slice(0, -1)) {
    at = join(at, part);
    if (!realFolder(at)) return false;
  }
  return true;
}

/** Removes `path` when it is plainly under `root`; true when something was there and went. */
export function removeUnder(root: string, path: string): boolean {
  if (!exists(path) || !plainlyUnder(root, path)) return false;
  rmSync(path, { recursive: true, force: true });
  return true;
}

const sessionIdIn = (name: string) => SESSION_ID.exec(name)?.[0]?.toLowerCase();

function removeClaudeSessions(root: string, sessions: ReadonlySet<string>): number {
  let removed = 0;
  const sweep = (dir: string) => {
    if (!realFolder(dir)) return;
    for (const name of entries(dir)) {
      const id = sessionIdIn(name);
      if (id && sessions.has(id) && removeUnder(root, join(dir, name))) removed++;
    }
  };
  const projects = join(root, "projects");
  if (realFolder(projects)) for (const folder of entries(projects)) sweep(join(projects, folder));
  for (const folder of CLAUDE_SESSION_FOLDERS) sweep(join(root, folder));
  return removed;
}

function removeCodexSessions(root: string, sessions: ReadonlySet<string>): number {
  let removed = 0;
  const walk = (dir: string, depth: number) => {
    if (depth > MAX_DEPTH || !realFolder(dir)) return;
    for (const name of entries(dir)) {
      const path = join(dir, name);
      if (realFolder(path)) { walk(path, depth + 1); continue; }
      const id = sessionIdIn(name);
      if (id && sessions.has(id) && removeUnder(root, path)) removed++;
    }
  };
  for (const folder of CODEX_SESSION_FOLDERS) walk(join(root, folder), 0);
  return removed;
}

function removePiSession(roots: readonly string[], file: string): number {
  if (!file.endsWith(".jsonl")) return 0;
  try { if (!lstatSync(file).isFile()) return 0; } catch { return 0; }
  return roots.some((root) => removeUnder(root, file)) ? 1 : 0;
}

/** The session ids a conversation's event log says its engines started. */
/** `ofCodex` gathers those the log says Codex started. */
function loggedSessions(dataDir: string, threadId: string, ofCodex: Set<string>): string[] {
  const file = join(dataDir, "events", `${threadId}.ndjson`);
  try {
    const stats = lstatSync(file);
    if (!stats.isFile() || stats.size > MAX_LOG_BYTES) return [];
  } catch {
    return [];
  }
  const found: string[] = [];
  for (const line of readFileSync(file, "utf8").split("\n")) {
    if (!line.includes('"session.started"')) continue;
    try {
      const event = JSON.parse(line) as { type?: unknown; provider?: unknown; threadId?: unknown; sessionId?: unknown };
      if (event.type === "session.started" && event.threadId === threadId && typeof event.sessionId === "string" && event.sessionId) {
        found.push(event.sessionId);
        if (event.provider === "codex") ofCodex.add(event.sessionId.toLowerCase());
      }
    } catch { /* a line cut short by a crash names nothing */ }
  }
  return found;
}

const isLink = (path: string) => {
  try { return lstatSync(path).isSymbolicLink(); } catch { return false; }
};

const cursorsOf = (cursors: Cursors): string[] => Object.values(cursors ?? {}).filter((cursor): cursor is string => typeof cursor === "string" && cursor !== "");

/** Removes one memory layer of a bot: its folder beside the bot's own, its journal and its indexed notes. */
export function removeMemoryLayer(dataDir: string, layer: string, records: MemoryLayerRecords): void {
  if (!isLayerId(layer)) return;
  removeUnder(dataDir, join(dataDir, "workspaces", layer));
  const journal = records.journalFile(layer);
  removeUnder(dirname(dirname(journal)), journal);
  records.forget(layer);
}

/** Where each engine keeps its sessions, for every environment an engine of this server runs with. */
export function engineSessionFolders(dataDir: string, environments: Iterable<Record<string, string | undefined>>): EngineSessionFolders {
  const claude = new Set<string>(), codex = new Set<string>(), pi = new Set<string>();
  const absolute = (value: string | undefined) => (value && isAbsolute(value) ? resolve(value) : null);
  for (const env of environments) {
    const home = absolute(env.HOME) ?? absolute(env.USERPROFILE);
    const claudeFolder = absolute(env.CLAUDE_CONFIG_DIR) ?? (home && join(home, ".claude"));
    const codexFolder = absolute(env.CODEX_HOME) ?? (home && join(home, ".codex"));
    if (claudeFolder) claude.add(claudeFolder);
    if (codexFolder) codex.add(codexFolder);
    if (home) pi.add(join(home, ".pi", "agent"));
  }
  // DmzBot's own Codex homes (codex-shared-home.ts): a ChatGPT plan's, and those of turns on the person's own sign-in.
  for (const kind of ["chatgpt-plan", "codex-own"]) {
    const homes = engineAccountDir(dataDir, kind);
    for (const home of entries(homes)) codex.add(join(homes, home, "codex"));
  }
  return { claude: [...claude], codex: [...codex], pi: [...pi] };
}

/** An instance's environment as its engine is started with it: the server's, the instance's own over it, and a Claude
 * account's folder (`config.configDir`, absolute or under `~/`) as CLAUDE_CONFIG_DIR. */
export function instanceEnvironment(base: Record<string, string | undefined>, instance: { environment?: Record<string, string>; config?: unknown }): Record<string, string | undefined> {
  const env = { ...base, ...instance.environment };
  const configDir = (instance.config as { configDir?: unknown } | null | undefined)?.configDir;
  const home = env.HOME ?? env.USERPROFILE;
  if (typeof configDir !== "string" || !configDir.trim()) return env;
  const named = configDir.trim();
  const folder = named === "~" ? home : named.startsWith("~/") && home ? join(home, named.slice(2)) : named;
  return folder && isAbsolute(folder) ? { ...env, CLAUDE_CONFIG_DIR: folder } : env;
}

interface Noted {
  attachments: Set<string>;
  sessions: Set<string>;
  /** The folders it worked in: a fork works in its source's folder, which may be left with no conversation. */
  folders: Set<string>;
}
const nothingNoted = (): Noted => ({ attachments: new Set(), sessions: new Set(), folders: new Set() });

export function createDeleteLeftovers(deps: DeleteLeftoversDeps) {
  const dataDir = resolve(deps.dataDir);
  const attachments = join(dataDir, "attachments");
  const warn = deps.warn ?? ((line: string) => console.warn(line));
  const defer = deps.defer ?? ((flush: () => void) => queueMicrotask(flush));
  const noted = new Map<string, Noted>();
  const gone = new Map<string, Noted>();
  const goneBots = new Set<string>();
  const goneRooms = new Set<string>();
  let scheduled = false;
  const tables = deps.data && createDataCleanup({
    ...deps.data,
    dataDir,
    warn,
    owners: {
      bot: (id) => deps.store.bots.some((bot) => bot.id === id),
      room: (id) => Boolean(deps.store.groups?.some((group) => group.id === id)),
      subject: (id) => deps.lines?.has(id) || deps.store.bots.some((bot) => bot.threadId === id || bot.tasks?.some((task) => task.threadId === id))
        || Boolean(deps.store.groups?.some((group) => group.threadId === id || group.tasks?.some((task) => task.threadId === id))),
    },
  });
  void tables?.resume();
  const ofCodex = new Set<string>();
  /** The built-in Codex engine's own cursor says whose it is even where the log is gone. */
  const noteCodexCursor = (cursors: Cursors) => { const cursor = cursors?.codex; if (typeof cursor === "string") ofCodex.add(cursor.toLowerCase()); };
  const codex = createCodexThreadDelete({ dataDir, commands: () => deps.codexClis?.() ?? [], warn });

  const attempt = (what: string, run: () => void): boolean => {
    try {
      run();
      return true;
    } catch (error) {
      warn(`delete leftovers: ${what} stayed behind: ${error instanceof Error ? error.message : String(error)}`);
      return false;
    }
  };

  function note(threadId: string): void {
    if (!ID.test(threadId)) return;
    const found = nothingNoted();
    for (const match of JSON.stringify(deps.store.messagesFor(threadId)).matchAll(ATTACHMENT)) found.attachments.add(match[1]!);
    for (const bot of deps.store.bots) {
      if (bot.threadId === threadId) noteCodexCursor(bot.resumeCursors);
      for (const task of bot.tasks ?? []) if (task.threadId === threadId) noteCodexCursor(task.resumeCursors);
      if (bot.threadId === threadId) for (const cursor of cursorsOf(bot.resumeCursors)) found.sessions.add(cursor);
      for (const task of bot.tasks ?? []) if (task.threadId === threadId) for (const cursor of cursorsOf(task.resumeCursors)) found.sessions.add(cursor);
      for (const task of bot.tasks ?? []) if (task.threadId === threadId && task.cwd) found.folders.add(task.cwd);
    }
    for (const group of deps.store.groups ?? []) {
      if (group.threadId === threadId && group.pinnedCwd) found.folders.add(group.pinnedCwd);
      for (const task of group.tasks ?? []) if (task.threadId === threadId && task.pinnedCwd) found.folders.add(task.pinnedCwd);
    }
    for (const session of loggedSessions(dataDir, threadId, ofCodex)) found.sessions.add(session);
    noted.delete(threadId);
    noted.set(threadId, found);
    if (noted.size > MAX_NOTED) noted.delete(noted.keys().next().value!);
  }

  /** On a Team Cloud each member's picture is named in their own people/<person>/profile.json. */
  function memberPictures(): string {
    const people = join(dataDir, "people");
    return entries(people).map((person) => {
      try { return readFileSync(join(people, person, "profile.json"), "utf8"); } catch { return ""; }
    }).join("\n");
  }

  /** Of these names, the stored uploads nothing but a transcript may use: not a picture, a member's picture or a kept file.
   * Null, with a warning, while what still uses uploads cannot be read. */
  function removable(names: Iterable<string>): string[] | null {
    const kept = deps.keptAttachments();
    if (!kept) { warn("delete leftovers: uploads stayed behind: what still uses them cannot be read right now"); return null; }
    const pictures = memberPictures();
    const found: string[] = [];
    for (const name of names) {
      const path = join(attachments, name);
      if (name.includes("..") || basename(name) !== name || kept.has(name) || pictures.includes(name) || !plainlyUnder(dataDir, path)) continue;
      attempt(`the upload ${name}`, () => { if (lstatSync(path, { throwIfNoEntry: false })?.isFile()) found.push(name); });
    }
    return found;
  }

  /** Asked again just before they go, since the pass gives the event loop back: a name something started using meanwhile stays. */
  function removeNow(names: readonly string[]): number {
    const going = removable(names) ?? [];
    if (!going.length) return 0;
    try {
      deps.deleteAttachments(going);
    } catch (error) {
      for (const name of going) warn(`delete leftovers: the upload ${name} stayed behind: ${error instanceof Error ? error.message : String(error)}`);
      return 0;
    }
    return going.length;
  }

  /** Resolves once every upload no remaining message names has gone; never rejects. */
  function removeAttachments(names: ReadonlySet<string>): Promise<void> {
    if (!names.size) return Promise.resolve();
    const candidates = removable(names);
    if (!candidates?.length) return Promise.resolve();
    return deps.references.removeUnreferenced(candidates, removeNow).then(() => {}, (error: unknown) => {
      for (const name of candidates) warn(`delete leftovers: the upload ${name} stayed behind: ${error instanceof Error ? error.message : String(error)}`);
    });
  }

  /** `sessions`: each with its conversation. `forgotten`: conversations that stay, whose own cursors do not keep one. */
  function removeSessions(sessions: ReadonlyMap<string, string>, forgotten: ReadonlySet<string> = new Set()): boolean {
    let all = true;
    if (!sessions.size) return all;
    const resumed = new Set(deps.store.bots.flatMap((bot) => [...(forgotten.has(bot.threadId ?? "") ? [] : cursorsOf(bot.resumeCursors)),
      ...(bot.tasks ?? []).filter((task) => !forgotten.has(task.threadId)).flatMap((task) => cursorsOf(task.resumeCursors))]));
    const ended = [...sessions.keys()].filter((session) => !resumed.has(session));
    const ids = new Set(ended.filter((session) => WHOLE_SESSION_ID.test(session)).map((session) => session.toLowerCase()));
    const files = ended.filter((session) => isAbsolute(session));
    if (!ids.size && !files.length) return all;
    const folders = deps.engineFolders();
    const reached = (roots: readonly string[]) => roots.filter((root) => !relative(dataDir, resolve(root)).startsWith("..") ? plainlyUnder(dataDir, root) && realFolder(root) : true);
    if (ids.size) {
      // Before their rollouts go, which are one of the two things that say which home holds them.
      if (deps.codexClis) attempt("codex databases", () => codex.remove(new Map(ended.map((session) => [session.toLowerCase(), sessions.get(session)!] as const).filter(([session]) => ids.has(session))), reached(folders.codex), ofCodex));
      for (const root of reached(folders.claude)) all = attempt(`engine sessions in ${root}`, () => void removeClaudeSessions(root, ids)) && all;
      // Security: nothing is removed through a Codex home that is a link; codex-thread-delete.ts says it instead.
      for (const root of reached(folders.codex).filter((one) => !isLink(one))) all = attempt(`engine sessions in ${root}`, () => void removeCodexSessions(root, ids)) && all;
    }
    for (const file of files) all = attempt(`the engine session ${file}`, () => void removePiSession(reached(folders.pi), file)) && all;
    return all;
  }

  /** For conversations that stay, whose words are being cut: the sessions the engines kept of them, their technical
   * records and what a turn left in their folders. Their rows are the caller's to cut. False when an engine's file would
   * not go: the records stay then, which are what names it, and it is asked again. */
  function forgetSessions(going: ReadonlyArray<{ botId: string; threadId: string }>): boolean {
    const threads = new Set(going.map(({ threadId }) => threadId).filter((threadId) => ID.test(threadId))), sessions = new Map<string, string>();
    for (const threadId of threads) {
      attempt(`engines of ${threadId}`, () => deps.closeEngines?.(threadId));
      for (const session of loggedSessions(dataDir, threadId, ofCodex)) sessions.set(session, threadId);
    }
    for (const bot of deps.store.bots) for (const task of bot.tasks ?? []) if (threads.has(task.threadId)) {
      noteCodexCursor(task.resumeCursors);
      for (const cursor of cursorsOf(task.resumeCursors)) sessions.set(cursor, task.threadId);
    }
    // The engine's files first: the records are what still names its sessions should this stop halfway.
    let all = false;
    attempt("engine sessions", () => { all = removeSessions(sessions, threads); });
    if (!all) return false;
    for (const threadId of threads) {
      for (const folder of ["events", "native"]) attempt(`the records of ${threadId}`, () => void removeUnder(dataDir, join(dataDir, folder, `${threadId}.ndjson`)));
      attempt(`box uploads of ${threadId}`, () => removeBoxUploads(threadId));
    }
    if (deps.folders) { const folders = deps.folders; attempt("conversation folders", () => folders.conversationsGone(threads, [])); }
    return true;
  }

  function removeBoxUploads(threadId: string): void {
    const root = join(dataDir, "box-uploads");
    for (const bot of entries(root)) removeUnder(dataDir, join(root, bot, threadId));
  }

  /** memory/threads/<thread>.md in the workspace of whichever bot kept the conversation. */
  function removeThreadNotes(threadId: string): void {
    const root = join(dataDir, "workspaces");
    for (const bot of entries(root)) removeUnder(dataDir, join(root, bot, "memory", "threads", `${threadId}.md`));
  }

  /** What only a channel's subject has, by its line or by the conversation that has none: its memory layer, with its notes
   * and tables, and its engine home. */
  /** What a channel's subject learned: its memory layers, with their notes and tables. */
  async function removeLayers(line: string): Promise<void> {
    const subject = subjectAudience(line);
    for (const layer of entries(join(dataDir, "workspaces")).filter((name) => isLayerId(name) && layerAudience(name) === subject)) {
      try { await deps.closeData?.(layer); } catch (error) { warn(`delete leftovers: the tables of ${layer} did not close: ${error instanceof Error ? error.message : String(error)}`); }
      attempt(`the memory layer ${layer}`, () => removeMemoryLayer(dataDir, layer, deps.layers));
    }
  }

  async function removeSubject(line: string): Promise<void> {
    const subject = subjectAudience(line), home = audienceHome(dataDir, subject);
    attempt(`the engine home of ${line}`, () => {
      if (!exists(home)) return;
      deps.keepSignIns?.(subject);
      removeUnder(dataDir, home);
    });
    await removeLayers(line);
  }

  function removeBot(botId: string): void {
    if (!ID.test(botId) || isLayerId(botId)) return;
    const removeCheckpoints = () => attempt(`checkpoints of ${botId}`, () => void removeUnder(dataDir, join(dataDir, "checkpoints", botId)));
    if (deps.checkpointsQuiet) void deps.checkpointsQuiet(botId).then(removeCheckpoints, removeCheckpoints);
    else removeCheckpoints();
    attempt(`box uploads of ${botId}`, () => void removeUnder(dataDir, join(dataDir, "box-uploads", botId)));
    const live = new Set(deps.store.bots.map((bot) => bot.id));
    for (const layer of entries(join(dataDir, "workspaces"))) {
      if (!isLayerId(layer) || baseBotId(layer) !== botId || live.has(layer)) continue;
      attempt(`the memory layer ${layer}`, () => removeMemoryLayer(dataDir, layer, deps.layers));
    }
  }

  /** The uploads, a subject's own folders and the data tables go after the rest, off this call: the promise resolves
   * once they have. */
  function flush(): Promise<void> {
    scheduled = false;
    const threads = new Map(gone);
    const bots = [...goneBots];
    const rooms = [...goneRooms];
    gone.clear();
    goneBots.clear();
    goneRooms.clear();
    let uploads = Promise.resolve();
    attempt("uploads", () => { uploads = removeAttachments(new Set([...threads.values()].flatMap((found) => [...found.attachments]))); });
    attempt("engine sessions", () => removeSessions(new Map([...threads].flatMap(([threadId, found]) => [...found.sessions].map((session) => [session, threadId] as const)))));
    for (const threadId of threads.keys()) attempt(`box uploads of ${threadId}`, () => removeBoxUploads(threadId));
    for (const threadId of threads.keys()) attempt(`notes of ${threadId}`, () => removeThreadNotes(threadId));
    const keys = new Set<string>();
    for (const threadId of threads.keys()) attempt(`the line of ${threadId}`, () => { const key = deps.lines ? deps.lines.forget(threadId) : threadId; if (key !== null) for (const one of [key, ...(deps.lines?.leftBy?.(key) ?? [])]) keys.add(one); });
    const subjects = [...keys].map(removeSubject);
    for (const botId of bots) attempt(`the lines of ${botId}`, () => deps.lines?.botGone?.(botId));
    for (const botId of bots) removeBot(botId);
    if (deps.folders) {
      const folders = deps.folders;
      attempt("conversation folders", () => folders.conversationsGone(threads.keys(), [...threads.values()].flatMap((found) => [...found.folders])));
      for (const botId of bots) if (!isLayerId(botId)) attempt(`conversation folders of ${botId}`, () => folders.botGone(botId));
    }
    const cleared = tables ? [...bots.map(tables.botGone), ...rooms.map(tables.roomGone), ...[...keys].map(tables.subjectGone)] : [];
    return Promise.all([uploads, ...subjects, ...cleared]).then(() => {});
  }

  function schedule(): void {
    if (scheduled) return;
    scheduled = true;
    defer(() => attempt("leftovers", () => void flush()));
  }

  deps.store.threadsGoing = (threadIds) => {
    for (const threadId of new Set(threadIds)) {
      attempt(`engines of ${threadId}`, () => deps.closeEngines?.(threadId));
      attempt(`leftovers of ${threadId}`, () => note(threadId));
    }
  };
  deps.store.onChange((change) => {
    if (change.type === "thread.deleted" && change.threadId && ID.test(change.threadId)) {
      gone.set(change.threadId, noted.get(change.threadId) ?? nothingNoted());
      noted.delete(change.threadId);
      schedule();
    } else if (change.type === "bot.deleted" && change.botId) {
      goneBots.add(change.botId);
      schedule();
    } else if (change.type === "group.deleted" && change.groupId) {
      goneRooms.add(change.groupId);
      schedule();
    }
  });

  /** `forgetLearned`: of a line that stays, what it learned (messenger-group-expiry.ts). */
  return { flush, forgetSessions, forgetLearned: removeLayers, removeUploads: removeAttachments, codex };
}
