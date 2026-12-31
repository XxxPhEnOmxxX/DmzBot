import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";

import { linkTestDirectory } from "../testing/symlink-capability.ts";
import { blockedCodexPlaces, createCodexThreadDelete, stuckCodexDeletes, type CodexThreadDelete } from "./codex-thread-delete.ts";

const FAKE = fileURLToPath(new URL("../testing/fake-codex-app-server.ts", import.meta.url));
const GONE = "11111111-1111-4111-8111-111111111111";
const KEPT = "22222222-2222-4222-8222-222222222222";
const WORDS = "the-deleted-words-".repeat(40);

const made: string[] = [];
const cleaners: CodexThreadDelete[] = [];
afterEach(() => {
  for (const cleaner of cleaners.splice(0)) cleaner.stop();
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function put(path: string, text = "x"): string {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
  return path;
}

/** A Codex home as codex-cli leaves it: the chat list in state_5.sqlite and a rollout per session. */
function codexHomeWith(home: string, sessions: Record<string, string>): void {
  mkdirSync(home, { recursive: true });
  const db = new DatabaseSync(join(home, "state_5.sqlite"));
  db.exec("PRAGMA journal_mode = WAL; CREATE TABLE threads (id TEXT PRIMARY KEY, first_user_message TEXT)");
  for (const [id, words] of Object.entries(sessions)) {
    db.prepare("INSERT INTO threads VALUES (?, ?)").run(id, words);
    put(join(home, "sessions", "2026", "12", "31", `rollout-2026-12-31T00-00-00-${id}.jsonl`), "{}");
  }
  db.close();
}

const bytesHold = (dir: string, words: string): boolean => readdirSync(dir, { withFileTypes: true }).some((entry) =>
  entry.isDirectory() ? bytesHold(join(dir, entry.name), words) : entry.isFile() && readFileSync(join(dir, entry.name)).includes(words));

function fixture() {
  chmodSync(FAKE, 0o755);
  const sandbox = mkdtempSync(join(tmpdir(), "dmz-codex-delete-"));
  made.push(sandbox);
  const dataDir = join(sandbox, "data"), home = join(dataDir, "engine-accounts", "codex-own", "a", "codex");
  const log = join(sandbox, "deletes.ndjson"), refuse = join(sandbox, "refuse");
  mkdirSync(dataDir, { recursive: true });
  codexHomeWith(home, { [GONE]: WORDS, [KEPT]: "the-words-that-stay" });
  const warned: string[] = [];
  const start = (commands: Array<Record<string, string>> = [{ OPENAI_API_KEY: "synthetic-not-for-the-child" }], maxScanEntries?: number) => {
    const cleaner = createCodexThreadDelete({
      dataDir,
      commands: () => commands.map((environment) => ({ cli: FAKE, environment })),
      testEnvironment: { FAKE_CODEX_DELETE_LOG: log, FAKE_CODEX_DELETE_FAIL_FILE: refuse },
      retryMs: [3_600_000],
      warn: (line) => { warned.push(line); },
      maxScanEntries,
    });
    cleaners.push(cleaner);
    return cleaner;
  };
  const asked = () => (existsSync(log) ? readFileSync(log, "utf8").trim().split("\n").map((line) => JSON.parse(line) as { threadId: string; home: string; holds: string[]; env: string[]; args: string[] }) : []);
  return { sandbox, dataDir, home, refuse, start, asked, warned, pending: join(dataDir, "codex-pending-delete.json") };
}

const conversations = (...pairs: Array<[string, string]>) => new Map(pairs);

describe("a deleted Codex session", () => {
  it("leaves no byte of its words in the home, and the other session stays", async () => {
    const { home, start, asked, pending } = fixture();
    const cleaner = start();
    cleaner.remove(conversations([GONE, "t1"]), [home]);
    await cleaner.idle();
    expect(asked().map((call) => call.threadId)).toEqual([GONE]);
    expect(bytesHold(home, WORDS)).toBe(false);
    expect(bytesHold(home, "the-words-that-stay")).toBe(true);
    expect(existsSync(pending)).toBe(false);
  });

  it("is asked of an app-server that sees only the databases and sessions, with no setting, sign-in or secret", async () => {
    const { home, start, asked } = fixture();
    put(join(home, "config.toml"), 'notify = ["planted"]');
    put(join(home, "auth.json"), "{}");
    const cleaner = start();
    cleaner.remove(conversations([GONE, "t1"]), [home]);
    await cleaner.idle();
    const [call] = asked();
    expect(call!.home).not.toBe(home);
    expect(call!.holds).toEqual(["archived_sessions", "sessions", "state_5.sqlite"]);
    expect(call!.env).not.toContain("OPENAI_API_KEY");
    expect(call!.args).toEqual(["app-server"]);
    expect(existsSync(call!.home)).toBe(false);
  });

  it("is not asked for in a home that does not hold it", async () => {
    const { home, start, asked, pending } = fixture();
    const cleaner = start();
    cleaner.remove(conversations(["33333333-3333-4333-8333-333333333333", "t1"]), [home]);
    await cleaner.idle();
    expect(asked()).toEqual([]);
    expect(existsSync(pending)).toBe(false);
  });

  it("is never looked for behind a planted link", async () => {
    const { sandbox, dataDir, start, pending } = fixture();
    const outside = join(sandbox, "outside");
    codexHomeWith(outside, { [GONE]: WORDS });
    mkdirSync(join(dataDir, "half"), { recursive: true });
    linkTestDirectory(join(outside, "sessions"), join(dataDir, "half", "sessions"));
    const cleaner = start();
    cleaner.remove(conversations([GONE, "t1"]), [join(dataDir, "half")]);
    await cleaner.idle();
    // Nothing behind the link is touched; the rollout there is still the session's words, so it is said.
    expect(bytesHold(outside, WORDS)).toBe(true);
    expect(existsSync(join(outside, "sessions", "2026", "12", "31", `rollout-2026-12-31T00-00-00-${GONE}.jsonl`))).toBe(true);
    expect(existsSync(pending)).toBe(true);
  });
});

describe("words behind a link are said to be still here", () => {
  it("a home that is a link is not looked into even to tell which sessions it has", async () => {
    const { sandbox, dataDir, start } = fixture();
    const real = join(sandbox, "empty-codex"), person = join(sandbox, "person");
    mkdirSync(real);
    linkTestDirectory(real, person);
    const cleaner = start();
    cleaner.remove(conversations([GONE, "t1"]), [person]);
    await cleaner.idle();
    await cleaner.retry();
    await cleaner.retry();
    // Nothing behind the link says whether it has the session, so it is not taken as absent.
    expect(stuckCodexDeletes(dataDir)).toEqual({ total: 1, blocked: 1 });
  });

  it("when the home itself is a link, nothing is read or run through it, and it stays said until the link goes", async () => {
    const { sandbox, dataDir, start, asked } = fixture();
    const real = join(sandbox, "dotfiles", "codex"), person = join(sandbox, "person");
    codexHomeWith(real, { [GONE]: WORDS });
    linkTestDirectory(real, person);
    const cleaner = start();
    cleaner.remove(conversations([GONE, "t1"]), [person]);
    await cleaner.idle();
    await cleaner.retry();
    await cleaner.retry();
    expect(asked()).toEqual([]);
    expect(bytesHold(real, WORDS)).toBe(true);
    expect(blockedCodexPlaces(dataDir)).toEqual({ folders: [person], links: [{ link: person, target: expect.stringContaining("codex") }] });
    expect(stuckCodexDeletes(dataDir)).toEqual({ total: 1, blocked: 1 });
    rmSync(person, { recursive: true });
    await cleaner.retry();
    expect(stuckCodexDeletes(dataDir)).toEqual({ total: 0, blocked: 0 });
    expect(bytesHold(real, WORDS)).toBe(true);
  });

  it("when the sessions folder is a link, until the link itself is gone", async () => {
    const { sandbox, dataDir, start } = fixture();
    const person = join(sandbox, "person"), kept = join(sandbox, "kept-sessions");
    codexHomeWith(person, { [GONE]: WORDS });
    rmSync(join(person, "sessions"), { recursive: true });
    const rollout = put(join(kept, "2026", `rollout-x-${GONE}.jsonl`), WORDS);
    linkTestDirectory(kept, join(person, "sessions"));
    const cleaner = start();
    cleaner.remove(conversations([GONE, "t1"]), [person]);
    await cleaner.idle();
    await cleaner.retry();
    await cleaner.retry();
    expect(stuckCodexDeletes(dataDir)).toEqual({ total: 1, blocked: 1 });
    // The target is never emptied, by the server or by app-server.
    expect(existsSync(rollout)).toBe(true);
    rmSync(join(person, "sessions"), { recursive: true });
    await cleaner.retry();
    expect(stuckCodexDeletes(dataDir)).toEqual({ total: 0, blocked: 0 });
    expect(existsSync(rollout)).toBe(true);
  });

  it.skipIf(process.platform === "win32")("when the chat database is a link", async () => {
    const { sandbox, dataDir, start } = fixture();
    const outside = join(sandbox, "outside"), person = join(sandbox, "person");
    codexHomeWith(outside, { [GONE]: WORDS });
    put(join(person, "sessions", `rollout-x-${GONE}.jsonl`));
    symlinkSync(join(outside, "state_5.sqlite"), join(person, "state_5.sqlite"));
    const cleaner = start();
    cleaner.remove(conversations([GONE, "t1"]), [person]);
    await cleaner.idle();
    await cleaner.retry();
    await cleaner.retry();
    expect(bytesHold(outside, WORDS)).toBe(true);
    expect(stuckCodexDeletes(dataDir)).toEqual({ total: 1, blocked: 1 });
    rmSync(join(person, "state_5.sqlite"));
    await cleaner.retry();
    expect(stuckCodexDeletes(dataDir)).toEqual({ total: 0, blocked: 0 });
  });
});

describe("what a boxed turn can plant in its own home", () => {
  it.skipIf(process.platform === "win32")("a database that is a link is never opened", async () => {
    const { sandbox, dataDir, start, asked } = fixture();
    const outside = join(sandbox, "outside"), planted = join(dataDir, "planted");
    codexHomeWith(outside, { [GONE]: WORDS });
    put(join(planted, "sessions", `rollout-x-${GONE}.jsonl`));
    symlinkSync(join(outside, "state_5.sqlite"), join(planted, "state_5.sqlite"));
    const cleaner = start();
    cleaner.remove(conversations([GONE, "t1"]), [planted]);
    await cleaner.idle();
    expect(asked().map((call) => call.holds)).toEqual([["archived_sessions", "sessions"]]);
    expect(bytesHold(outside, WORDS)).toBe(true);
    expect(existsSync(join(dataDir, "codex-pending-delete.json"))).toBe(true);
  });

  it("a home outside the server's data naming databases inside it is not followed", async () => {
    const { sandbox, dataDir, start } = fixture();
    const person = join(sandbox, "person"), other = join(dataDir, "engine-homes", "team", ".codex");
    codexHomeWith(person, { [GONE]: WORDS });
    codexHomeWith(other, { [GONE]: "another-audiences-words" });
    put(join(person, "config.toml"), `sqlite_home = ${JSON.stringify(other)}\n`);
    const cleaner = start();
    cleaner.remove(conversations([GONE, "t1"]), [person]);
    await cleaner.idle();
    expect(bytesHold(other, "another-audiences-words")).toBe(true);
    expect(bytesHold(person, WORDS)).toBe(false);
  });

  it("a sqlite_home that reaches into the server's data through a link is not followed", async () => {
    const { sandbox, dataDir, start } = fixture();
    const person = join(sandbox, "person"), other = join(dataDir, "engine-homes", "team", ".codex"), way = join(sandbox, "way");
    codexHomeWith(person, { [GONE]: WORDS });
    codexHomeWith(other, { [GONE]: "another-audiences-words" });
    linkTestDirectory(join(dataDir, "engine-homes"), way);
    put(join(person, "config.toml"), `sqlite_home = ${JSON.stringify(join(way, "team", ".codex"))}\n`);
    const cleaner = start();
    cleaner.remove(conversations([GONE, "t1"]), [person]);
    await cleaner.idle();
    expect(bytesHold(other, "another-audiences-words")).toBe(true);
    expect(bytesHold(person, WORDS)).toBe(false);
  });

  it("a database Codex did not make, beside its own, is left exactly as it was", async () => {
    const { sandbox, start } = fixture();
    const person = join(sandbox, "person"), named = join(sandbox, "databases");
    codexHomeWith(named, { [GONE]: WORDS });
    put(join(person, "sessions", `rollout-x-${GONE}.jsonl`));
    put(join(person, "config.toml"), `sqlite_home = ${JSON.stringify(named)}\n`);
    const other = join(named, "notes.sqlite");
    const db = new DatabaseSync(other);
    db.exec("CREATE TABLE notes (words TEXT); INSERT INTO notes VALUES (hex(randomblob(9000))); DELETE FROM notes");
    db.close();
    const before = readFileSync(other), when = new Date("2020-01-01T00:00:00Z");
    utimesSync(other, when, when);
    const cleaner = start();
    cleaner.remove(conversations([GONE, "t1"]), [person]);
    await cleaner.idle();
    expect(bytesHold(named, WORDS)).toBe(false);
    expect(readFileSync(other).equals(before)).toBe(true);
    expect(statSync(other).mtime).toEqual(when);
  });

  it("the message board Codex can keep is compacted like its other databases", async () => {
    const { home, start } = fixture();
    const board = join(home, "agent_message_board_1.sqlite");
    const db = new DatabaseSync(board);
    db.exec(`PRAGMA secure_delete = 0; CREATE TABLE posts (words TEXT); INSERT INTO posts VALUES ('${WORDS}'); DELETE FROM posts`);
    db.close();
    expect(bytesHold(home, WORDS)).toBe(true);
    const cleaner = start();
    cleaner.remove(conversations([GONE, "t1"]), [home]);
    await cleaner.idle();
    expect(bytesHold(home, WORDS)).toBe(false);
  });

  it("a Codex database this server does not know keeps the session noted, and is not touched", async () => {
    const { dataDir, home, start, pending } = fixture();
    for (const name of ["logs_2.sqlite", "future_board_1.sqlite"]) {
      const db = new DatabaseSync(join(home, name));
      db.exec("CREATE TABLE posts (words TEXT)");
      db.close();
    }
    const unknown = join(home, "future_board_1.sqlite"), before = readFileSync(unknown), when = new Date("2020-01-01T00:00:00Z");
    utimesSync(unknown, when, when);
    const cleaner = start();
    cleaner.remove(conversations([GONE, "t1"]), [home]);
    await cleaner.idle();
    await cleaner.retry();
    await cleaner.retry();
    expect(stuckCodexDeletes(dataDir)).toEqual({ total: 1, blocked: 1 });
    expect(existsSync(pending)).toBe(true);
    expect(readFileSync(unknown).equals(before)).toBe(true);
    expect(statSync(unknown).mtime).toEqual(when);
    // The log database is one the server knows about: it does not hold this up.
    rmSync(unknown);
    await cleaner.retry();
    expect(stuckCodexDeletes(dataDir)).toEqual({ total: 0, blocked: 0 });
  });

  it("a session only an unknown database could hold is noted, not taken as gone", async () => {
    const { sandbox, dataDir, start } = fixture();
    const person = join(sandbox, "person");
    put(join(person, "future_board_1.sqlite"), "");
    const cleaner = start();
    cleaner.remove(conversations([GONE, "t1"]), [person]);
    await cleaner.idle();
    await cleaner.retry();
    await cleaner.retry();
    expect(stuckCodexDeletes(dataDir)).toEqual({ total: 1, blocked: 1 });
  });

  it("the journal left beside a removed database still holds the words: it stays noted", async () => {
    const { sandbox, dataDir, start } = fixture();
    const person = join(sandbox, "person");
    put(join(person, "future_board_1.sqlite"), "");
    const cleaner = start();
    cleaner.remove(conversations([GONE, "t1"]), [person]);
    await cleaner.idle();
    await cleaner.retry();
    await cleaner.retry();
    // A person removes the databases by hand and leaves a write-ahead log behind.
    rmSync(join(person, "future_board_1.sqlite"));
    const journal = put(join(person, "state_5.sqlite-wal"), WORDS);
    await cleaner.retry();
    expect(stuckCodexDeletes(dataDir)).toEqual({ total: 1, blocked: 1 });
    rmSync(journal);
    await cleaner.retry();
    expect(stuckCodexDeletes(dataDir)).toEqual({ total: 0, blocked: 0 });
  });

  it.skipIf(process.platform === "win32")("a database that is a link stays noted until the link goes, with or without a target", async () => {
    const { sandbox, dataDir, start } = fixture();
    const person = join(sandbox, "person"), outside = join(sandbox, "outside");
    codexHomeWith(outside, { [GONE]: WORDS });
    put(join(person, "sessions", `rollout-x-${GONE}.jsonl`));
    symlinkSync(join(outside, "state_5.sqlite"), join(person, "state_5.sqlite"));
    const cleaner = start();
    cleaner.remove(conversations([GONE, "t1"]), [person]);
    await cleaner.idle();
    await cleaner.retry();
    await cleaner.retry();
    expect(stuckCodexDeletes(dataDir)).toEqual({ total: 1, blocked: 1 });
    rmSync(join(outside, "state_5.sqlite"));
    await cleaner.retry();
    expect(stuckCodexDeletes(dataDir)).toEqual({ total: 1, blocked: 1 });
    rmSync(join(person, "state_5.sqlite"));
    await cleaner.retry();
    expect(stuckCodexDeletes(dataDir)).toEqual({ total: 0, blocked: 0 });
  });

  it.skipIf(process.platform === "win32")("links that loop inside sessions/ are never walked: it ends at once and stays noted", async () => {
    const { dataDir, home, start, asked } = fixture();
    for (let n = 0; n < 12; n++) symlinkSync(".", join(home, "sessions", `loop-${n}`));
    symlinkSync("/", join(home, "sessions", "everything"));
    const cleaner = start();
    const before = performance.now();
    cleaner.remove(conversations([GONE, "t1"]), [home]);
    expect(performance.now() - before).toBeLessThan(2_000);
    await cleaner.idle();
    await cleaner.retry();
    await cleaner.retry();
    expect(stuckCodexDeletes(dataDir)).toEqual({ total: 1, blocked: 1 });
    // A folder with a link in it is not handed to app-server either.
    expect(asked().every((call) => call.holds.includes("state_5.sqlite"))).toBe(true);
  });

  it.each([["deeper", 1_000], ["larger", 5]])("a sessions tree %s than the server looks through stays noted", async (kind, ceiling) => {
    const { dataDir, home, start } = fixture();
    if (kind === "deeper") put(join(home, "sessions", ..."abcdefghij".split(""), "rollout-x-other.jsonl"));
    else for (let n = 0; n < 20; n++) put(join(home, "sessions", `other-${n}.jsonl`));
    const cleaner = start(undefined, ceiling);
    const never = "33333333-3333-4333-8333-333333333333";
    cleaner.remove(conversations([never, "t9"]), [home]);
    await cleaner.idle();
    await cleaner.retry();
    await cleaner.retry();
    expect(stuckCodexDeletes(dataDir)).toEqual({ total: 1, blocked: 1 });
  });

  it("what the server cannot tell counts Codex's sessions only, and not those another home is known to hold", async () => {
    const { sandbox, dataDir, home, start } = fixture();
    const person = join(sandbox, "person"), claude = "33333333-3333-4333-8333-333333333333", lost = "44444444-4444-4444-8444-444444444444";
    put(join(person, "future_board_1.sqlite"), "");
    const cleaner = start();
    cleaner.remove(conversations([GONE, "t1"], [claude, "t2"], [lost, "t3"]), [home, person], new Set([GONE, lost]));
    await cleaner.idle();
    await cleaner.retry();
    await cleaner.retry();
    expect(stuckCodexDeletes(dataDir)).toEqual({ total: 1, blocked: 1 });
  });

  it.skipIf(process.platform === "win32")("says where the links are and what they point to, as text, without touching the target", async () => {
    const { sandbox, dataDir, start, warned } = fixture();
    const person = join(sandbox, "person"), target = join(sandbox, "somewhere-that-is-not-there");
    put(join(person, "sessions", `rollout-x-${GONE}.jsonl`));
    symlinkSync(target, join(person, "state_5.sqlite"));
    const cleaner = start();
    cleaner.remove(conversations([GONE, "t1"]), [person]);
    await cleaner.idle();
    await cleaner.retry();
    await cleaner.retry();
    expect(blockedCodexPlaces(dataDir)).toEqual({ folders: [person], links: [{ link: join(person, "state_5.sqlite"), target }] });
    expect(existsSync(target)).toBe(false);
    expect(warned.length).toBeGreaterThan(0);
    expect(warned.filter((line) => line.includes(sandbox) || line.includes(GONE))).toEqual([]);
  });

  it("a config.toml naming another audience's databases is not followed", async () => {
    const { dataDir, home, start } = fixture();
    const other = join(dataDir, "engine-homes", "team", ".codex");
    codexHomeWith(other, { [GONE]: "another-audiences-words" });
    put(join(home, "config.toml"), `sqlite_home = ${JSON.stringify(other)}\n`);
    const cleaner = start();
    cleaner.remove(conversations([GONE, "t1"]), [home]);
    await cleaner.idle();
    expect(bytesHold(other, "another-audiences-words")).toBe(true);
    expect(bytesHold(home, WORDS)).toBe(false);
  });
});

describe("where each home's databases are", () => {
  it.each(["larger than a setting", "a link"])("a config.toml that is %s is not read, and the session stays noted", async (kind) => {
    const { sandbox, start, pending } = fixture();
    const person = join(sandbox, "person"), named = join(sandbox, "databases"), config = `sqlite_home = ${JSON.stringify(named)}\n`;
    codexHomeWith(person, { [GONE]: WORDS });
    codexHomeWith(named, { [GONE]: "words-in-the-named-folder" });
    if (kind === "a link") symlinkSync(put(join(sandbox, "settings.toml"), config), join(person, "config.toml"));
    else put(join(person, "config.toml"), config + "#".repeat(70_000));
    const cleaner = start();
    cleaner.remove(conversations([GONE, "t1"]), [person]);
    await cleaner.idle();
    expect(bytesHold(named, "words-in-the-named-folder")).toBe(true);
    expect(bytesHold(person, WORDS)).toBe(false);
    expect(existsSync(pending)).toBe(true);
  });

  it.skipIf(process.platform === "win32")("a config.toml that is a pipe does not stop the server", async () => {
    const { sandbox, dataDir, start, pending } = fixture();
    const person = join(sandbox, "person");
    codexHomeWith(person, { [GONE]: WORDS });
    execFileSync("mkfifo", [join(person, "config.toml")]);
    const cleaner = start();
    cleaner.remove(conversations([GONE, "t1"]), [person]);
    await cleaner.idle();
    expect(bytesHold(person, WORDS)).toBe(false);
    expect(existsSync(pending)).toBe(true);
    // Removing files does not tell where the databases are: this stays with those still being tried.
    await cleaner.retry();
    await cleaner.retry();
    expect(stuckCodexDeletes(dataDir)).toEqual({ total: 1, blocked: 0 });
  });

  it("is settled home by home, each instance's CODEX_SQLITE_HOME for its own", async () => {
    const { sandbox, start, pending } = fixture();
    const homes = ["one", "two"].map((name) => ({ home: join(sandbox, name), databases: join(sandbox, `${name}-databases`) }));
    for (const { home, databases } of homes) {
      put(join(home, "sessions", `rollout-x-${GONE}.jsonl`));
      codexHomeWith(databases, { [GONE]: WORDS });
    }
    const cleaner = start(homes.map(({ home, databases }) => ({ CODEX_HOME: home, CODEX_SQLITE_HOME: databases })));
    cleaner.remove(conversations([GONE, "t1"]), homes.map(({ home }) => home));
    await cleaner.idle();
    expect(homes.map(({ databases }) => bytesHold(databases, WORDS))).toEqual([false, false]);
    expect(existsSync(pending)).toBe(false);
  });

  it("one home's session is never taken to the folder another instance names for its own home", async () => {
    const { sandbox, start } = fixture();
    const homes = ["one", "two"].map((name) => ({ home: join(sandbox, name), databases: join(sandbox, `${name}-databases`) }));
    for (const { home, databases } of homes) {
      put(join(home, "sessions", `rollout-x-${GONE}.jsonl`));
      codexHomeWith(databases, { [GONE]: WORDS });
    }
    const cleaner = start(homes.map(({ home, databases }) => ({ CODEX_HOME: home, CODEX_SQLITE_HOME: databases })));
    cleaner.remove(conversations([GONE, "t1"]), [homes[0]!.home]);
    await cleaner.idle();
    expect(homes.map(({ databases }) => bytesHold(databases, WORDS))).toEqual([false, true]);
  });

  it("is looked through once for all of a bot's sessions, not once for each", () => {
    const { home, start } = fixture();
    for (let n = 0; n < 1500; n++) put(join(home, "sessions", "2026", "11", `rollout-x-other-${n}.jsonl`));
    const cleaner = start();
    const many = new Map(Array.from({ length: 500 }, (_, n) => [`44444444-4444-4444-8444-${String(n).padStart(12, "0")}`, "t1"] as const));
    const before = performance.now();
    cleaner.remove(many, [home]);
    expect(performance.now() - before).toBeLessThan(2_000);
  });
});

describe("a Codex session that would not go", () => {
  it("is noted by its ids and folder only, in a file of the server's own, and counted after three tries", async () => {
    const { dataDir, home, refuse, start, pending } = fixture();
    put(refuse, "fail");
    const cleaner = start();
    cleaner.remove(conversations([GONE, "t1"]), [home]);
    await cleaner.idle();
    expect(stuckCodexDeletes(dataDir)).toEqual({ total: 0, blocked: 0 });
    expect(readFileSync(pending, "utf8")).not.toContain("the-deleted-words");
    expect(JSON.parse(readFileSync(pending, "utf8"))).toEqual({ pending: [{ session: GONE, conversation: "t1", home, attempts: 1 }] });
    if (process.platform !== "win32") expect(statSync(pending).mode & 0o077).toBe(0);
    await cleaner.retry();
    await cleaner.retry();
    expect(stuckCodexDeletes(dataDir)).toEqual({ total: 1, blocked: 0 });
    rmSync(refuse);
    await cleaner.retry();
    expect(stuckCodexDeletes(dataDir)).toEqual({ total: 0, blocked: 0 });
    expect(existsSync(pending)).toBe(false);
    expect(bytesHold(home, WORDS)).toBe(false);
  });

  it("is tried again when the server starts, though its rollout is gone", async () => {
    const { home, refuse, start, pending } = fixture();
    put(refuse, "unsupported");
    const first = start();
    first.remove(conversations([GONE, "t1"]), [home]);
    await first.idle();
    first.stop();
    rmSync(join(home, "sessions"), { recursive: true });
    rmSync(refuse);
    const second = start();
    await second.idle();
    expect(existsSync(pending)).toBe(false);
    expect(bytesHold(home, WORDS)).toBe(false);
  });
});
