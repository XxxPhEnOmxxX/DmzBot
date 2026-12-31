import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";

import { linkTestDirectory } from "../testing/symlink-capability.ts";
import { createCodexThreadDelete, stuckCodexDeletes, type CodexThreadDelete } from "./codex-thread-delete.ts";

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
  const start = () => {
    const cleaner = createCodexThreadDelete({
      dataDir,
      commands: () => [{ cli: FAKE, environment: { OPENAI_API_KEY: "synthetic-not-for-the-child" } }],
      testEnvironment: { FAKE_CODEX_DELETE_LOG: log, FAKE_CODEX_DELETE_FAIL_FILE: refuse },
      retryMs: [3_600_000],
      warn: () => {},
    });
    cleaners.push(cleaner);
    return cleaner;
  };
  const asked = () => (existsSync(log) ? readFileSync(log, "utf8").trim().split("\n").map((line) => JSON.parse(line) as { threadId: string; home: string; holds: string[]; env: string[]; args: string[] }) : []);
  return { sandbox, dataDir, home, refuse, start, asked, pending: join(dataDir, "codex-pending-delete.json") };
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
    const { sandbox, dataDir, start, asked, pending } = fixture();
    const outside = join(sandbox, "outside"), planted = join(dataDir, "planted");
    codexHomeWith(outside, { [GONE]: WORDS });
    linkTestDirectory(outside, planted);
    mkdirSync(join(dataDir, "half"), { recursive: true });
    linkTestDirectory(join(outside, "sessions"), join(dataDir, "half", "sessions"));
    const cleaner = start();
    cleaner.remove(conversations([GONE, "t1"]), [planted, join(dataDir, "half")]);
    await cleaner.idle();
    expect(asked()).toEqual([]);
    expect(bytesHold(outside, WORDS)).toBe(true);
    expect(existsSync(pending)).toBe(false);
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

describe("a Codex session that would not go", () => {
  it("is noted by its ids and folder only, in a file of the server's own, and counted after three tries", async () => {
    const { dataDir, home, refuse, start, pending } = fixture();
    put(refuse, "fail");
    const cleaner = start();
    cleaner.remove(conversations([GONE, "t1"]), [home]);
    await cleaner.idle();
    expect(stuckCodexDeletes(dataDir)).toBe(0);
    expect(readFileSync(pending, "utf8")).not.toContain("the-deleted-words");
    expect(JSON.parse(readFileSync(pending, "utf8"))).toEqual({ pending: [{ session: GONE, conversation: "t1", home, attempts: 1 }] });
    if (process.platform !== "win32") expect(statSync(pending).mode & 0o077).toBe(0);
    await cleaner.retry();
    await cleaner.retry();
    expect(stuckCodexDeletes(dataDir)).toBe(1);
    rmSync(refuse);
    await cleaner.retry();
    expect(stuckCodexDeletes(dataDir)).toBe(0);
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
