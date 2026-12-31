// Codex keeps its own copy of a conversation in SQLite databases in its home, besides the rollout file delete-leftovers.ts
// removes. `thread/delete` takes the rows out, and only VACUUM and a truncating checkpoint take the bytes out of the files
// (measured on codex-cli 0.177.4, docs/changes/registro/2026-12-29-22.md). What could not be erased is noted, by session
// id and folder only, and tried again until it is.
//
// Security: a Codex home is writable by a boxed turn, and `codex app-server` runs what its config.toml names (MCP servers,
// notify). So the app-server here runs in a home of its own with no config and no sign-in, holding links to nothing but
// that home's databases and session folders, each checked to be a real folder or a real file with one name.
import { spawn } from "node:child_process";
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { isAbsolute, join, relative, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";

import { writeFileAtomic } from "../atomic.ts";
import { augmentedPath } from "../env-path.ts";
import { codexHome } from "../drivers/codex-identity.ts";
import { killCliTree, spawnCli } from "../procs.ts";

const PENDING_FILE = "codex-pending-delete.json";
const SESSION_FOLDERS = ["sessions", "archived_sessions"] as const;
/** Security: the only files ever opened for writing, by codex-cli 0.177.4's own names, so nothing else that lies in a
 * folder a home names is touched. Its diagnostic log, which never held a conversation's words, is left out. */
const DATABASES = ["state_5.sqlite", "thread_history_1.sqlite", "goals_1.sqlite", "memories_1.sqlite", "queue_1.sqlite", "turn_metadata_1.sqlite", "agent_message_board_1.sqlite"];
/** The chat list, under any version's name. */
const CHAT_LIST = /^state_\d+\.sqlite$/;
/** Codex names its databases `<what>_<version>.sqlite`. One not listed above is never written, and never passed off as
 * erased; the log database holds no conversation. */
const unknownDatabase = (name: string) => /^[a-z][a-z_]*_\d+\.sqlite$/.test(name) && !DATABASES.includes(name) && !/^logs_\d+\.sqlite$/.test(name);
const RETRY_MS = [60_000, 600_000, 3_600_000];
const RPC_TIMEOUT_MS = 60_000;
const COMPACT_TIMEOUT_MS = 300_000;
/** After this many failures the settings screen says the words are still on this server. */
const STUCK_AFTER = 3;
/** Far more than a `sqlite_home` line needs. */
const MAX_CONFIG_BYTES = 64 * 1024;
const SESSION_ID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

interface Pending {
  session: string;
  conversation: string;
  home: string;
  attempts: number;
  /** Waiting will not erase it: a person has to (a link in the way, or a database this server does not write). */
  blocked?: boolean;
}

class Blocked extends Error {}

export interface CodexCommand {
  cli: string;
  /** Read for CODEX_SQLITE_HOME only: nothing of it reaches the app-server. */
  environment?: Record<string, string | undefined>;
}

export interface CodexThreadDeleteDeps {
  dataDir: string;
  /** The Codex programs of this server, tried in order. */
  commands(): readonly CodexCommand[];
  warn?(line: string): void;
  retryMs?: readonly number[];
  /** Added to the app-server's environment, for the fake one in tests. */
  testEnvironment?: Record<string, string>;
}

function stats(path: string) {
  try { return lstatSync(path); } catch { return null; }
}
const realFolder = (path: string) => stats(path)?.isDirectory() === true;
const ownFile = (path: string) => { const found = stats(path); return found?.isFile() === true && found.nlink === 1; };
const inside = (parent: string, child: string) => { const path = relative(parent, child); return !path.startsWith("..") && !isAbsolute(path); };

const realPath = (path: string) => { try { return realpathSync(path); } catch { return resolve(path); } };
const isFolder = (path: string) => { try { return statSync(path).isDirectory(); } catch { return false; } };

function names(dir: string): string[] {
  try { return readdirSync(dir); } catch { return []; }
}

/** A database the server may open: a real file with one name, whose journal is not a link SQLite would write through. */
const openable = (file: string) => ownFile(file) && ["-wal", "-shm", "-journal"].every((suffix) => { const found = stats(file + suffix); return !found || found.isFile(); });

function databases(dir: string): string[] {
  return realFolder(dir) ? DATABASES.filter((name) => openable(join(dir, name))) : [];
}

interface DatabaseHomes {
  folders: string[];
  /** Why the home's own word on where they are was not read. */
  unread: string | null;
}

/** Where a home's databases are: the home, and what its config.toml names as `sqlite_home`, else the CODEX_SQLITE_HOME of
 * each instance that runs in that home. Inside the server's data a home only ever has its own: another folder there is
 * another audience's.
 * Security: of a home outside it, config.toml is read for that one line, and only as a small plain file: a link, a pipe or
 * a device there would stop the server. */
function databaseHomes(dataDir: string, home: string, environments: ReadonlyArray<Record<string, string | undefined>>): DatabaseHomes {
  if (inside(dataDir, home)) return { folders: [home], unread: null };
  const file = join(home, "config.toml"), found = stats(file);
  if (found && !(found.isFile() && found.size <= MAX_CONFIG_BYTES)) return { folders: [home], unread: "config.toml is not a small plain file, so where the databases are is unknown" };
  let config = "";
  try { if (found) config = readFileSync(file, "utf8"); } catch { return { folders: [home], unread: "config.toml cannot be read" }; }
  const line = /^\s*sqlite_home\s*=\s*["']([^"']+)["']/m.exec(config.split(/^\s*\[/m)[0] ?? "")?.[1];
  const named = line ? [line] : environments.filter((env) => codexHome(env) === home).map((env) => env.CODEX_SQLITE_HOME);
  // By where it really leads: a link on the way can reach into the server's data.
  const outside = named.filter((one): one is string => Boolean(one) && isAbsolute(one!) && !inside(dataDir, resolve(one!)) && !inside(realPath(dataDir), realPath(one!)));
  return { folders: [...new Set([home, ...outside.map((one) => resolve(one))])], unread: null };
}

/** The sessions a rollout is named after. Links are looked through for names only, never opened or written. */
function rolloutSessions(dir: string, found: Set<string>, depth = 0): void {
  if (depth > 6 || !isFolder(dir)) return;
  for (const name of names(dir)) {
    const id = SESSION_ID.exec(name)?.[0]?.toLowerCase();
    if (id) found.add(id);
    else rolloutSessions(join(dir, name), found, depth + 1);
  }
}

function listed(file: string): string[] {
  let db: DatabaseSync | undefined;
  try {
    db = new DatabaseSync(file, { readOnly: true });
    return db.prepare("SELECT id FROM threads").all().map((row) => String(row.id));
  } catch {
    return [];
  } finally {
    db?.close();
  }
}

const rollouts = (home: string): Set<string> => {
  const found = new Set<string>();
  for (const folder of SESSION_FOLDERS) rolloutSessions(join(home, folder), found);
  return found;
};

/** The logs a removed database left behind: its words can still be in them, and no database is there to empty them. */
const orphanJournals = (dir: string) => names(dir).filter((name) => {
  const base = /^(.+\.sqlite)-(?:wal|journal)$/.exec(name)?.[1];
  return base !== undefined && (DATABASES.includes(base) || unknownDatabase(base)) && !existsSync(join(dir, base)) && existsSync(join(dir, name));
});

/** A link whose target is gone holds nothing any more. */
const databaseNames = (dir: string) => names(dir).filter((name) => (DATABASES.includes(name) || unknownDatabase(name)) && existsSync(join(dir, name)));

/** Which of these sessions `home` has, looked for once for all of them. A home that is a link is only looked through for
 * rollouts: its databases are not opened. */
function held(home: string, dbHomes: readonly string[], sessions: Iterable<string>): string[] {
  if (!isFolder(home)) return [];
  const found = rollouts(home);
  // A database this server cannot read may have any of them.
  if (dbHomes.some((dbHome) => orphanJournals(dbHome).length || databaseNames(dbHome).some(unknownDatabase))) return [...sessions];
  if (realFolder(home)) {
    for (const dbHome of dbHomes) {
      for (const name of databases(dbHome).filter((one) => CHAT_LIST.test(one))) for (const id of listed(join(dbHome, name))) found.add(id);
    }
  }
  return [...sessions].filter((session) => found.has(session));
}

/** Why some of these sessions' words may stay where the server will not write: said, never passed off as erased. */
function outOfReach(dbHome: string): string | null {
  if (stats(dbHome) && !realFolder(dbHome)) return "the databases' folder is a link";
  if (orphanJournals(dbHome).length) return "the log of a removed database is still there";
  for (const name of databaseNames(dbHome)) {
    if (unknownDatabase(name)) return `${name} is a database this server does not erase`;
    if (!openable(join(dbHome, name))) return `${name} is a link, or has a second name`;
  }
  return null;
}

/** In a process of its own: VACUUM of a large database would stop the server for as long as it takes. */
const COMPACT = `
const { DatabaseSync } = require("node:sqlite");
for (const file of process.argv.slice(1)) {
  const db = new DatabaseSync(file);
  db.exec("PRAGMA busy_timeout = 10000; VACUUM");
  const { busy } = db.prepare("PRAGMA wal_checkpoint(TRUNCATE)").get();
  db.close();
  if (busy) process.exit(3);
}`;

function compact(files: readonly string[]): Promise<void> {
  if (!files.length) return Promise.resolve();
  return new Promise((done, failed) => {
    const child = spawn(process.execPath, ["--no-warnings", "-e", COMPACT, ...files], { env: {}, stdio: "ignore", timeout: COMPACT_TIMEOUT_MS });
    child.once("error", failed);
    child.once("exit", (code) => code === 0 ? done() : failed(new Error("a Codex database is in use and was not compacted")));
  });
}

/** `thread/delete` for each session on one app-server. Resolves with those whose rows are gone. */
async function deleteRows(command: CodexCommand, home: string, dbHome: string, sessions: readonly string[], extra: Record<string, string> = {}): Promise<Set<string>> {
  const scratch = mkdtempSync(join(tmpdir(), "dmz-codex-delete-"));
  const gone = new Set<string>();
  let child: ReturnType<typeof spawnCli> | undefined;
  try {
    const clean = join(scratch, "codex");
    mkdirSync(clean);
    // Codex needs both folders to be there: without one it refuses a session it could delete.
    for (const folder of SESSION_FOLDERS) {
      if (realFolder(join(home, folder))) symlinkSync(join(home, folder), join(clean, folder), process.platform === "win32" ? "junction" : undefined);
      else mkdirSync(join(clean, folder));
    }
    for (const name of databases(dbHome)) symlinkSync(join(dbHome, name), join(clean, name));
    const env: Record<string, string> = { PATH: augmentedPath(), HOME: scratch, USERPROFILE: scratch, CODEX_HOME: clean, CODEX_SQLITE_HOME: clean, ...extra };
    for (const name of ["SystemRoot", "TEMP", "TMP"]) if (process.env[name]) env[name] = process.env[name]!;
    child = spawnCli(command.cli, ["app-server"], { cwd: scratch, env, stdio: ["pipe", "pipe", "pipe"] });
    const app = child;
    app.stderr.resume();
    app.stdin.on("error", () => {});
    const waiting = new Map<number, (answer: { error?: { code?: number; message?: string } }) => void>();
    let buffer = "", ended: Error | undefined, stop: (error: Error) => void = () => {};
    const exited = new Promise<never>((_, reject) => { stop = (error) => { ended = error; reject(error); }; });
    exited.catch(() => {});
    app.once("error", (error) => stop(error));
    app.once("exit", () => stop(new Error("the Codex app-server stopped")));
    app.stdout.on("data", (chunk) => {
      buffer += String(chunk);
      for (let end = buffer.indexOf("\n"); end >= 0; end = buffer.indexOf("\n")) {
        const line = buffer.slice(0, end);
        buffer = buffer.slice(end + 1);
        try {
          const answer = JSON.parse(line) as { id?: unknown };
          if (typeof answer.id === "number") waiting.get(answer.id)?.(answer as never);
        } catch { /* not a frame */ }
      }
    });
    let id = 0;
    const request = async (method: string, params: unknown) => {
      if (ended) throw ended;
      const sent = ++id;
      let timer: NodeJS.Timeout | undefined;
      const answer = new Promise<{ error?: { code?: number; message?: string } }>((done, failed) => {
        waiting.set(sent, done);
        timer = setTimeout(() => failed(new Error(`Codex did not answer ${method}`)), RPC_TIMEOUT_MS);
      });
      app.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id: sent, method, params })}\n`);
      try { return await Promise.race([answer, exited]); } finally { clearTimeout(timer); waiting.delete(sent); }
    };
    await request("initialize", { clientInfo: { name: "dmzbot", title: "DmzBot", version: "1" } });
    app.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", method: "initialized" })}\n`);
    for (const session of sessions) {
      const { error } = await request("thread/delete", { threadId: session });
      // Codex answers so when it has neither the rows nor the file: nothing of the session is listed any more.
      if (!error || /no rollout found/i.test(error.message ?? "")) gone.add(session);
      else throw new Error(`Codex refused thread/delete: ${error.message ?? error.code}`);
    }
    return gone;
  } finally {
    if (child) await killCliTree(child, 2_000);
    rmSync(scratch, { recursive: true, force: true });
  }
}

function read(file: string): Pending[] {
  try {
    const { pending } = JSON.parse(readFileSync(file, "utf8")) as { pending?: Pending[] };
    return (pending ?? []).filter((one) => typeof one?.session === "string" && typeof one.conversation === "string" && typeof one.home === "string" && typeof one.attempts === "number");
  } catch {
    return [];
  }
}

/** How many deleted conversations still have their words on this server after repeated tries, and of those how many
 * waiting will not help. */
export function stuckCodexDeletes(dataDir: string): { total: number; blocked: number } {
  const stuck = read(join(dataDir, PENDING_FILE)).filter((one) => one.attempts >= STUCK_AFTER);
  const count = (entries: readonly Pending[]) => new Set(entries.map((one) => one.conversation)).size;
  return { total: count(stuck), blocked: count(stuck.filter((one) => one.blocked)) };
}

export type CodexThreadDelete = ReturnType<typeof createCodexThreadDelete>;

export function createCodexThreadDelete(deps: CodexThreadDeleteDeps) {
  const dataDir = resolve(deps.dataDir), file = join(dataDir, PENDING_FILE);
  const warn = deps.warn ?? ((line: string) => console.warn(line));
  const delays = deps.retryMs ?? RETRY_MS;
  let pending = read(file);
  let running: Promise<void> = Promise.resolve();
  let timer: NodeJS.Timeout | undefined;
  let stopped = false;
  const key = (one: Pick<Pending, "session" | "home">) => `${one.session}\n${one.home}`;

  function save(): void {
    try {
      if (pending.length) writeFileAtomic(file, `${JSON.stringify({ pending })}\n`, { mode: 0o600 });
      else rmSync(file, { force: true });
    } catch (error) {
      warn(`codex delete: what is left to erase could not be noted: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  const environments = (commands: readonly CodexCommand[]) => [process.env, ...commands.map((command) => command.environment ?? {})];

  async function erase(home: string, entries: readonly Pending[]): Promise<void> {
    if (!stats(home)) return;
    const commands = deps.commands();
    const { folders, unread } = databaseHomes(dataDir, home, environments(commands));
    const sessions = entries.map((one) => one.session);
    const rolloutLeft = () => { const found = rollouts(home); return sessions.some((session) => found.has(session)); };
    if (!realFolder(home)) {
      // Nothing is written through the link; once a person has removed the files by hand, nothing is left.
      if (rolloutLeft() || folders.some((folder) => databaseNames(folder).length || orphanJournals(folder).length)) throw new Blocked("the Codex home is a link");
      if (unread) throw new Error(unread);
      return;
    }
    for (const dbHome of folders.filter((folder) => stats(folder))) {
      let failure: unknown = new Error("no Codex program on this server");
      let done = false;
      for (const command of commands.length ? commands : [{ cli: "codex" }]) {
        try {
          await deleteRows(command, home, dbHome, sessions, deps.testEnvironment);
          done = true;
          break;
        } catch (error) {
          failure = error;
        }
      }
      if (!done) throw failure;
      await compact(databases(dbHome).map((name) => join(dbHome, name)));
    }
    const left = folders.map((folder) => outOfReach(folder)).find(Boolean) ?? (rolloutLeft() ? "a rollout of the session is still there" : null);
    if (left) throw new Blocked(left);
    // Removing files would not say where the databases are: this is tried again, and clears once config.toml is read.
    if (unread) throw new Error(unread);
  }

  async function pass(): Promise<void> {
    const homes = new Map<string, Pending[]>();
    for (const one of pending) homes.set(one.home, [...(homes.get(one.home) ?? []), one]);
    for (const [home, entries] of homes) {
      if (stopped) return;
      const tried = new Set(entries.map(key));
      try {
        await erase(home, entries);
        pending = pending.filter((one) => !tried.has(key(one)));
      } catch (error) {
        for (const one of pending) {
          if (!tried.has(key(one))) continue;
          one.attempts++;
          one.blocked = error instanceof Blocked || undefined;
        }
        warn(`codex delete: the words of ${tried.size} deleted session(s) are still in ${home}: ${error instanceof Error ? error.message : String(error)}`);
      }
      save();
    }
  }

  function run(): Promise<void> {
    running = running.then(pass).then(schedule, schedule);
    return running;
  }

  function schedule(): void {
    clearTimeout(timer);
    if (stopped || !pending.length) return;
    const tries = Math.min(...pending.map((one) => one.attempts));
    timer = setTimeout(() => void run(), delays[Math.min(Math.max(tries - 1, 0), delays.length - 1)]);
    timer.unref?.();
  }

  // What an earlier run could not erase, once whoever creates this has finished starting.
  if (pending.length) {
    running = new Promise<void>((ready) => setImmediate(ready));
    void run();
  }

  return {
    /** Notes which of these sessions (each with its conversation) a home holds, before anything of them is removed, and
     * erases them off the caller's call. */
    remove(sessions: ReadonlyMap<string, string>, homes: readonly string[]): void {
      const known = new Set(pending.map(key));
      const commands = deps.commands();
      let added = false;
      for (const home of homes.map((one) => resolve(one))) {
        const { folders } = databaseHomes(dataDir, home, environments(commands));
        for (const session of held(home, folders, sessions.keys())) {
          if (known.has(key({ session, home }))) continue;
          pending.push({ session, conversation: sessions.get(session)!, home, attempts: 0 });
          added = true;
        }
      }
      if (!added) return;
      save();
      void run();
    },
    idle: () => running,
    retry: run,
    stop(): void {
      stopped = true;
      clearTimeout(timer);
    },
  };
}
