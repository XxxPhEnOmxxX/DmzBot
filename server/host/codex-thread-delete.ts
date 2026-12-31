// Codex keeps its own copy of a conversation in SQLite databases in its home, besides the rollout file delete-leftovers.ts
// removes. `thread/delete` takes the rows out, and only VACUUM and a truncating checkpoint take the bytes out of the files
// (measured on codex-cli 0.177.4, docs/changes/registro/2026-12-29-22.md). What could not be erased is noted, by session
// id and folder only, and tried again until it is.
//
// Security: a Codex home is writable by a boxed turn, and `codex app-server` runs what its config.toml names (MCP servers,
// notify). So the app-server here runs in a home of its own with no config and no sign-in, holding links to nothing but
// that home's databases and session folders, each checked to be a real folder or a real file with one name.
import { spawn } from "node:child_process";
import { lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { isAbsolute, join, relative, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";

import { writeFileAtomic } from "../atomic.ts";
import { augmentedPath } from "../env-path.ts";
import { killCliTree, spawnCli } from "../procs.ts";

const PENDING_FILE = "codex-pending-delete.json";
const SESSION_FOLDERS = ["sessions", "archived_sessions"] as const;
const DATABASE = /\.sqlite$/;
/** Codex's diagnostic log never held a conversation's words (same measurement), and is by far its largest database. */
const LOGS = /^logs_\d+\.sqlite$/;
const RETRY_MS = [60_000, 600_000, 3_600_000];
const RPC_TIMEOUT_MS = 60_000;
const COMPACT_TIMEOUT_MS = 300_000;
/** After this many failures the settings screen says the words are still on this server. */
const STUCK_AFTER = 3;

interface Pending {
  session: string;
  conversation: string;
  home: string;
  attempts: number;
}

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

function names(dir: string): string[] {
  try { return readdirSync(dir); } catch { return []; }
}

/** The databases of `dir` that are Codex's own files: one whose journal is a link is left alone, as SQLite would write through it. */
function databases(dir: string): string[] {
  if (!realFolder(dir)) return [];
  return names(dir).filter((name) => DATABASE.test(name) && ownFile(join(dir, name))
    && ["-wal", "-shm", "-journal"].every((suffix) => { const found = stats(join(dir, name + suffix)); return !found || found.isFile(); }));
}

/** Where a home's databases are: config.toml's `sqlite_home`, else CODEX_SQLITE_HOME, else the home. Inside the server's
 * data a home only ever has its own: another folder there is another audience's. */
function databaseHome(dataDir: string, home: string, environment: Record<string, string | undefined>): string {
  if (inside(dataDir, home)) return home;
  let config = "";
  try { config = readFileSync(join(home, "config.toml"), "utf8"); } catch {}
  const named = /^\s*sqlite_home\s*=\s*["']([^"']+)["']/m.exec(config.split(/^\s*\[/m)[0] ?? "")?.[1] ?? environment.CODEX_SQLITE_HOME;
  return named && isAbsolute(named) && !inside(dataDir, resolve(named)) ? resolve(named) : home;
}

function namedByRollout(dir: string, session: string, depth = 0): boolean {
  if (depth > 6 || !realFolder(dir)) return false;
  return names(dir).some((name) => name.toLowerCase().includes(session) || namedByRollout(join(dir, name), session, depth + 1));
}

function listed(file: string, session: string): boolean {
  let db: DatabaseSync | undefined;
  try {
    db = new DatabaseSync(file, { readOnly: true });
    return db.prepare("SELECT 1 FROM threads WHERE id = ?").get(session) !== undefined;
  } catch {
    return false;
  } finally {
    db?.close();
  }
}

function holds(home: string, dbHome: string, session: string): boolean {
  if (!realFolder(home)) return false;
  return SESSION_FOLDERS.some((folder) => namedByRollout(join(home, folder), session))
    || databases(dbHome).filter((name) => name.startsWith("state_")).some((name) => listed(join(dbHome, name), session));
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

/** How many deleted conversations still have their words on this server after repeated tries. */
export function stuckCodexDeletes(dataDir: string): number {
  return new Set(read(join(dataDir, PENDING_FILE)).filter((one) => one.attempts >= STUCK_AFTER).map((one) => one.conversation)).size;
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

  async function erase(home: string, entries: readonly Pending[]): Promise<void> {
    const commands = deps.commands();
    let failure: unknown = new Error("no Codex program on this server");
    for (const command of commands.length ? commands : [{ cli: "codex" }]) {
      try {
        const dbHome = databaseHome(dataDir, home, command.environment ?? process.env);
        if (!realFolder(home)) return;
        await deleteRows(command, home, dbHome, entries.map((one) => one.session), deps.testEnvironment);
        await compact(databases(dbHome).filter((name) => !LOGS.test(name)).map((name) => join(dbHome, name)));
        return;
      } catch (error) {
        failure = error;
      }
    }
    throw failure;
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
        for (const one of pending) if (tried.has(key(one))) one.attempts++;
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
      let added = false;
      for (const home of homes.map((one) => resolve(one))) {
        const dbHome = databaseHome(dataDir, home, process.env);
        for (const [session, conversation] of sessions) {
          if (known.has(key({ session, home })) || !holds(home, dbHome, session)) continue;
          pending.push({ session, conversation, home, attempts: 0 });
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
