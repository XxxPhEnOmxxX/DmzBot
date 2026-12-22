import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createConversationCleanup, type ConversationCleanupDeps } from "./conversation-cleanup-host.ts";
import { engineSessionFolders } from "./delete-leftovers.ts";

const DAY = 24 * 60 * 60_000;
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const LIVE = id(1), ENDED = id(2), ORPHAN = id(3), UNRECORDED = id(4);

let root: string, dataDir: string, home: string, logs: string[];
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "conversation-cleanup-"));
  home = join(root, "home");
  dataDir = join(root, "data");
  logs = [];
  mkdirSync(join(dataDir, "events"), { recursive: true });
});
afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
  rmSync(root, { recursive: true, force: true });
});

function put(path: string, text = "x"): string {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
  const old = new Date(Date.now() - 10 * DAY);
  utimesSync(path, old, old);
  return path;
}
const started = (sessionId: string) => `${JSON.stringify({ type: "session.started", sessionId })}\n`;
const session = (sessionId: string) => put(join(home, ".claude", "projects", "-work", `${sessionId}.jsonl`));
const result = (threadId: string) => put(join(dataDir, "tool-results", threadId, `${"a".repeat(64)}.txt`));

function transcripts(...threads: string[]) {
  const db = new DatabaseSync(join(dataDir, "messages.db"));
  db.exec("CREATE TABLE messages (thread_id TEXT, json TEXT)");
  for (const thread of threads) db.prepare("INSERT INTO messages VALUES (?, '{}')").run(thread);
  db.close();
}

const records = {
  bots: [{ id: "scout", threadId: "main", tasks: [{ threadId: "main", resumeCursors: { claude: LIVE } }] }],
  groups: [{ id: "g", threadId: "room" }],
};

/** Starts the cleanup and runs both sweeps' first pass. */
async function firstPasses(over: Partial<ConversationCleanupDeps> = {}) {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  createConversationCleanup({
    dataDir, env: {}, store: records, settings: () => "", turnsRunning: () => false, log: (line) => { logs.push(line); },
    engineFolders: () => engineSessionFolders(dataDir, [{ HOME: home }]), ...over,
  });
  // A pass is over once it saved its stamp, or said why it did nothing.
  const pass = (stamp: string, tag: string) => vi.waitFor(() => expect(existsSync(join(dataDir, "cache", `${stamp}.json`)) || logs.some((line) => line.startsWith(`[${tag}] pass failed`))).toBe(true), { timeout: 10_000 });
  await vi.advanceTimersByTimeAsync(5 * 60_000);
  await pass("tool-results-sweep", "tool-results");
  await vi.advanceTimersByTimeAsync(2 * 60_000);
  await pass("engine-session-sweep", "engine-sessions");
}

describe("the sweeps as the server runs them", () => {
  function seed() {
    writeFileSync(join(dataDir, "events", "main.ndjson"), started(LIVE) + started(ENDED));
    writeFileSync(join(dataDir, "events", "gone.ndjson"), started(ORPHAN));
    writeFileSync(join(dataDir, "events", "only-in-transcripts.ndjson"), started(UNRECORDED));
    return {
      ended: session(ENDED),
      kept: [session(LIVE), session(UNRECORDED), result("main"), result("room"), result("only-in-transcripts"),
        put(join(home, ".claude", "settings.json"), "{}"), put(join(home, ".cache", "claude-cli-nodejs", "-work", "mcp-logs-x", "old.jsonl")),
        put(join(dataDir, "workspaces", "scout", "MEMORY.md")), put(join(dataDir, "task-workspaces", "scout", "gone", "report.md"))],
      gone: [session(ORPHAN), result("gone")],
    };
  }

  it("take what deleted conversations left and the sessions a living one moved off a week ago, nothing else", async () => {
    const files = seed();
    transcripts("main", "only-in-transcripts");
    await firstPasses();
    expect([...files.gone, files.ended].filter(existsSync)).toEqual([]);
    expect(files.kept.filter((path) => !existsSync(path))).toEqual([]);
    expect(readFileSync(join(home, ".claude", "settings.json"), "utf8")).toBe("{}");
  });

  it("leave a living conversation's ended session until it is a week untouched", async () => {
    const files = seed();
    transcripts("main", "only-in-transcripts");
    const lately = new Date(Date.now() - 6 * DAY);
    utimesSync(files.ended, lately, lately);
    await firstPasses();
    expect(files.gone.filter(existsSync)).toEqual([]);
    expect([files.ended, ...files.kept].filter((path) => !existsSync(path))).toEqual([]);
  });

  it.each<[string, () => void, Partial<ConversationCleanupDeps>]>([
    ["the transcripts cannot be read", () => {}, {}],
    ["no conversation is known at all", () => transcripts(), { store: { bots: [], groups: [] } }],
    ["a report was asked for", () => transcripts("main"), { env: { DMZ_TOOL_RESULTS_SWEEP: "report", DMZ_ENGINE_SESSION_SWEEP: "report" } }],
  ])("take nothing when %s", async (_name, arrange, over) => {
    const files = seed();
    arrange();
    await firstPasses(over);
    expect([...files.gone, files.ended, ...files.kept].filter((path) => !existsSync(path))).toEqual([]);
  });
});
