import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createAttachmentReferences } from "../attachment-references.ts";
import { subjectAudience } from "../audience.ts";
import { EngineHomes } from "../engine-homes/engine-homes.ts";
import { audienceHome } from "../engine-homes/layout.ts";
import { rowsOfConversations } from "../testing/message-rows-fixture.ts";
import { linkTestDirectory } from "../testing/symlink-capability.ts";
import { createDeleteLeftovers, engineSessionFolders, instanceEnvironment, plainlyUnder, removeMemoryLayer, removeUnder, type DeleteLeftoversDeps } from "./delete-leftovers.ts";

const SESSION = "11111111-1111-4111-8111-111111111111";
const LOGGED = "22222222-2222-4222-8222-222222222222";
const SHARED = "33333333-3333-4333-8333-333333333333";
const upload = (n: number) => `0000000${n}-0000-4000-8000-000000000000.png`;
const MEMBER = "p_bobbobbobbobbobbobbobb";

const made: string[] = [];
afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function put(path: string, text = "x"): string {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
  return path;
}

type Task = { threadId: string; resumeCursors?: Record<string, unknown>; cwd?: string };
type Bot = { id: string; threadId?: string; resumeCursors?: Record<string, unknown>; tasks?: Task[] };

function fixture(over: Partial<DeleteLeftoversDeps> = {}) {
  const sandbox = mkdtempSync(join(tmpdir(), "dmz-delete-leftovers-"));
  made.push(sandbox);
  const dataDir = join(sandbox, "data");
  const home = join(sandbox, "home");
  const outside = join(sandbox, "outside");
  for (const dir of [join(dataDir, "attachments"), home, outside]) mkdirSync(dir, { recursive: true });
  const messages = new Map<string, unknown[]>();
  const bots: Bot[] = [];
  const kept = new Set<string>();
  const warnings: string[] = [];
  const forgotten: string[] = [];
  let listener: (change: { type: string; threadId?: string; botId?: string }) => void = () => {};
  const store: DeleteLeftoversDeps["store"] = { get bots() { return bots; }, messagesFor: (threadId) => messages.get(threadId) ?? [], onChange: (added) => { listener = added; }, threadsGoing: () => {} };
  const leftovers = createDeleteLeftovers({
    dataDir,
    store,
    references: createAttachmentReferences({ rows: rowsOfConversations(messages) }),
    keptAttachments: () => kept,
    deleteAttachments: (names) => { for (const name of names) rmSync(join(dataDir, "attachments", name)); },
    engineFolders: () => engineSessionFolders(dataDir, [{ HOME: home }]),
    layers: { journalFile: (layer) => join(dataDir, "memory-journal", `${layer}.ndjson`), forget: (layer) => { forgotten.push(layer); } },
    defer: () => {},
    warn: (line) => { warnings.push(line); },
    ...over,
  });
  const say = (threadId: string, ...names: string[]) => {
    messages.set(threadId, names.map((name) => ({ role: "user", kind: "text", text: `![image](/api/attachments/${name})` })));
    for (const name of names) put(join(dataDir, "attachments", name));
  };
  /** The store's own order: told before, the transcript and the record go, told after. */
  const deleteThreads = (...threadIds: string[]) => {
    store.threadsGoing(threadIds);
    for (const threadId of threadIds) {
      messages.delete(threadId);
      for (const bot of bots) bot.tasks = bot.tasks?.filter((task) => task.threadId !== threadId);
      listener({ type: "thread.deleted", threadId });
    }
    return leftovers.flush();
  };
  const deleteBot = (botId: string) => {
    const bot = bots.find((one) => one.id === botId)!;
    const threadIds = (bot.tasks ?? []).map((task) => task.threadId);
    store.threadsGoing(threadIds);
    bots.splice(bots.indexOf(bot), 1);
    for (const threadId of threadIds) {
      messages.delete(threadId);
      listener({ type: "thread.deleted", threadId });
    }
    listener({ type: "bot.deleted", botId });
    return leftovers.flush();
  };
  const stored = (name: string) => existsSync(join(dataDir, "attachments", name));
  const logSession = (threadId: string, sessionId: string) =>
    put(join(dataDir, "events", `${threadId}.ndjson`), `${JSON.stringify({ type: "session.started", threadId, sessionId })}\n`);
  return { sandbox, dataDir, home, outside, messages, bots, kept, warnings, forgotten, say, deleteThreads, deleteBot, stored, logSession, store, leftovers };
}

describe("a deleted conversation's uploads", () => {
  it("go with it", async () => {
    const { bots, say, deleteThreads, stored } = fixture();
    bots.push({ id: "scout", tasks: [{ threadId: "t1" }, { threadId: "t2" }] });
    say("t1", upload(1));
    await deleteThreads("t1");
    expect(stored(upload(1))).toBe(false);
  });

  it("stay while another conversation, a picture, a member's picture or a routine still names them", async () => {
    const { dataDir, bots, kept, say, deleteThreads, stored } = fixture();
    bots.push({ id: "scout", tasks: [{ threadId: "t1" }, { threadId: "t2" }] });
    say("t2", upload(1));
    say("t1", upload(1), upload(2), upload(3), upload(4));
    kept.add(upload(2));
    put(join(dataDir, "people", MEMBER, "profile.json"), JSON.stringify({ name: "Bob", avatarUrl: `/api/attachments/${upload(4)}` }));
    await deleteThreads("t1");
    expect([stored(upload(1)), stored(upload(2)), stored(upload(3)), stored(upload(4))]).toEqual([true, true, false, true]);
  });

  it("go once every conversation that named them is deleted together", async () => {
    const { bots, say, deleteThreads, stored } = fixture();
    bots.push({ id: "scout", tasks: [{ threadId: "t1" }, { threadId: "t2" }, { threadId: "t3" }] });
    say("t1", upload(1));
    say("t2", upload(1));
    await deleteThreads("t1", "t2");
    expect(stored(upload(1))).toBe(false);
  });

  it("stay when the delete did not happen", async () => {
    const { bots, say, store, leftovers, stored } = fixture();
    bots.push({ id: "scout", tasks: [{ threadId: "t1" }] });
    say("t1", upload(1));
    store.threadsGoing(["t1"]);
    await leftovers.flush();
    expect(stored(upload(1))).toBe(true);
  });

  it("stay, with a warning, while what still uses uploads cannot be read", async () => {
    const { bots, say, deleteThreads, stored, warnings } = fixture({ keptAttachments: () => null });
    bots.push({ id: "scout", tasks: [{ threadId: "t1" }] });
    say("t1", upload(1));
    await deleteThreads("t1");
    expect(stored(upload(1))).toBe(true);
    expect(warnings.join("\n")).toContain("uploads stayed behind");
  });

  it("never reach a file outside attachments/ a message names", async () => {
    const { dataDir, bots, messages, deleteThreads } = fixture();
    bots.push({ id: "scout", tasks: [{ threadId: "t1" }] });
    const config = put(join(dataDir, "config.json"));
    messages.set("t1", [{ text: "attachments/../config.json and attachments/..\\config.json" }]);
    await deleteThreads("t1");
    expect(existsSync(config)).toBe(true);
  });

  it("take the conversation's box uploads folder too", async () => {
    const { dataDir, bots, deleteThreads } = fixture();
    bots.push({ id: "scout", tasks: [{ threadId: "t1" }, { threadId: "t2" }] });
    const mine = put(join(dataDir, "box-uploads", "scout", "t1", upload(1)));
    const others = put(join(dataDir, "box-uploads", "scout", "t2", upload(2)));
    await deleteThreads("t1");
    expect([existsSync(dirname(mine)), existsSync(others)]).toEqual([false, true]);
  });

  it("take the conversation's own notes, and leave the bot's memory and its other conversations' notes", async () => {
    const { dataDir, bots, deleteThreads } = fixture();
    bots.push({ id: "counsel", tasks: [{ threadId: "t1" }, { threadId: "t2" }] });
    const memory = join(dataDir, "workspaces", "counsel");
    const mine = put(join(memory, "memory", "threads", "t1.md"));
    const others = put(join(memory, "memory", "threads", "t2.md"));
    const index = put(join(memory, "MEMORY.md"));
    await deleteThreads("t1");
    expect([existsSync(mine), existsSync(others), existsSync(index)]).toEqual([false, true, true]);
  });
});

describe("a deleted subject's conversation", () => {
  const layerOf = (threadId: string) => `counsel--subject-${threadId}`;
  const subjects = (over: Partial<DeleteLeftoversDeps> = {}) => {
    const one = fixture(over);
    one.bots.push({ id: "counsel", tasks: [{ threadId: "s1" }, { threadId: "s2" }] });
    const kept = ["s1", "s2"].map((threadId) => [
      put(join(one.dataDir, "workspaces", layerOf(threadId), "memory", "threads", `${threadId}.md`)), put(join(one.dataDir, "workspaces", layerOf(threadId), "data.duckdb")),
      put(join(audienceHome(one.dataDir, subjectAudience(threadId)), ".codex", "notes.txt")),
    ]);
    const common = put(join(one.dataDir, "workspaces", "counsel", "MEMORY.md"));
    return { ...one, common, there: () => kept.map((files) => files.map((file) => existsSync(file))) };
  };

  it("takes its notes, tables and engine home, and nothing of another subject or of the bot", async () => {
    const steps: string[] = [], one = subjects({ closeData: async (layer) => { steps.push(layer); expect(one.there()[0]![1]).toBe(true); }, keepSignIns: (audience) => { steps.push(audience); expect(one.there()[0]![2]).toBe(true); } });
    await one.deleteThreads("s1");
    expect(one.there()).toEqual([[false, false, false], [true, true, true]]);
    expect(existsSync(one.common)).toBe(true);
    expect(one.forgotten).toEqual([layerOf("s1")]);
    expect(steps.sort()).toEqual([layerOf("s1"), "subject:s1"]);
  });

  it("leaves the engine home, with a warning, while its sign-ins could not be kept, and the tables go all the same", async () => {
    const one = subjects({ closeData: () => Promise.reject(new Error("busy")), keepSignIns: () => { throw new Error("no team file"); } });
    await one.deleteThreads("s1");
    expect(one.there()[0]).toEqual([false, false, true]);
    expect(one.warnings.join("\n")).toContain("no team file");
  });

  it("takes what a line has with the line's last conversation, and nothing before", async () => {
    const sessions = new Set(["t1", "t2"]);
    const one = subjects({ lines: { forget: (threadId) => { if (!sessions.delete(threadId)) return threadId; return sessions.size ? null : "s1"; }, has: () => false } });
    one.bots.push({ id: "lined", tasks: [{ threadId: "t1" }, { threadId: "t2" }] });
    await one.deleteThreads("t1");
    expect(one.there()).toEqual([[true, true, true], [true, true, true]]);
    await one.deleteThreads("t2");
    expect(one.there()).toEqual([[false, false, false], [true, true, true]]);
  });

  it("takes with a line what other bots remember of work handed on from it alone", async () => {
    const one = subjects({ lines: { forget: () => "gone", has: () => false, leftBy: (line) => (line === "gone" ? ["s1"] : []) } });
    one.bots.push({ id: "lined", tasks: [{ threadId: "t1" }] });
    await one.deleteThreads("t1");
    expect(one.there()).toEqual([[false, false, false], [true, true, true]]);
  });

  it("takes it once both conversations of the line go together", async () => {
    const sessions = new Set(["t1", "t2"]);
    const one = subjects({ lines: { forget: (threadId) => { sessions.delete(threadId); return sessions.size ? null : "s1"; }, has: () => false } });
    one.bots.push({ id: "lined", tasks: [{ threadId: "t1" }, { threadId: "t2" }] });
    await one.deleteThreads("t1", "t2");
    expect(one.there()).toEqual([[false, false, false], [true, true, true]]);
  });

  describe("whose engine renewed the team's sign-in", () => {
    /** Real homes and the real cleanup. `renews`: the engine of that conversation wrote its own copy, as it does outside a box. */
    const signedIn = () => {
      const homes = new EngineHomes(), one = subjects({ keepSignIns: (audience) => homes.keepSignIns(audience, [{ HOME: one.home }]) });
      homes.start({ dataDir: one.dataDir, serverHome: one.home, audienceOf: subjectAudience, threads: () => [], log: () => {}, commonSignIns: true });
      const minutesAgo = (path: string, text: string, minutes: number) => { writeFileSync(path, text); const at = Date.now() / 1000 - minutes * 60; utimesSync(path, at, at); };
      const team = put(join(one.home, ".codex", "auth.json"));
      minutesAgo(team, '{"token":"first"}', 60);
      const copy = (threadId: string) => join(audienceHome(one.dataDir, subjectAudience(threadId)), ".codex", "auth.json");
      const starts = (threadId: string) => { homes.within(threadId, () => homes.forSpawn({ HOME: one.home })); return JSON.parse(readFileSync(copy(threadId), "utf8")).token; };
      for (const threadId of ["s1", "s2"]) starts(threadId);
      return { ...one, starts, team: (token: string, minutes: number) => minutesAgo(team, JSON.stringify({ token }), minutes), renews: (threadId: string, token: string, minutes: number) => minutesAgo(copy(threadId), JSON.stringify({ token }), minutes) };
    };

    it("leaves it to the next conversation", async () => {
      const one = signedIn();
      one.renews("s1", "renewed", 5);
      await one.deleteThreads("s1");
      expect(one.starts("s3")).toBe("renewed");
    });

    it("never puts an older one over the team's, as after a turn in the box, which writes the team's own file", async () => {
      const one = signedIn();
      one.renews("s1", "older", 30);
      one.team("renewed", 5);
      await one.deleteThreads("s1");
      expect(one.starts("s3")).toBe("renewed");
    });

    it("leaves the newest of two deleted one after the other, in either order", async () => {
      for (const order of [["s1", "s2"], ["s2", "s1"]] as const) {
        const one = signedIn();
        one.renews("s1", "second", 20);
        one.renews("s2", "third", 5);
        for (const threadId of order) await one.deleteThreads(threadId);
        expect(one.starts("s3"), order.join()).toBe("third");
      }
    });
  });

  it("never follows the engine home's link to the team's sign-in", async () => {
    const one = subjects(), team = put(join(one.outside, "auth.json"));
    linkTestDirectory(one.outside, join(audienceHome(one.dataDir, subjectAudience("s1")), "credentials"));
    await one.deleteThreads("s1");
    expect([one.there()[0]![2], existsSync(team)]).toEqual([false, true]);
  });
});

describe("a deleted conversation's engine sessions", () => {
  it("go from Claude's and Codex's folders, by the session it resumes and the ones its log says it started", async () => {
    const { home, bots, deleteThreads, logSession } = fixture();
    bots.push({ id: "scout", tasks: [{ threadId: "t1", resumeCursors: { claude: SESSION } }, { threadId: "t2", resumeCursors: { claude: SHARED } }] });
    logSession("t1", LOGGED);
    const claude = join(home, ".claude");
    const mine = [
      put(join(claude, "projects", "-work-site", `${SESSION}.jsonl`)),
      put(join(claude, "projects", "-work-site", SESSION, "subagents", "agent-1.jsonl")),
      put(join(claude, "projects", "-work-other", `${LOGGED}.jsonl`)),
      put(join(claude, "file-history", SESSION, "a@v1")),
      put(join(claude, "session-env", SESSION, "env")),
      put(join(claude, "todos", `${SESSION}-agent-${SESSION}.json`)),
      put(join(claude, "debug", `${SESSION}.txt`)),
      put(join(home, ".codex", "sessions", "2026", "11", "10", `rollout-2026-11-10T10-00-00-${SESSION}.jsonl`)),
      put(join(home, ".codex", "archived_sessions", `rollout-2026-11-09T10-00-00-${LOGGED}.jsonl`)),
    ];
    const others = [
      put(join(claude, "projects", "-work-site", `${SHARED}.jsonl`)),
      put(join(claude, ".credentials.json")),
      put(join(claude, "history.jsonl")),
      put(join(home, ".codex", "sessions", "2026", "11", "10", `rollout-2026-11-10T11-00-00-${SHARED}.jsonl`)),
      put(join(home, ".codex", "auth.json")),
    ];
    await deleteThreads("t1");
    expect(mine.filter(existsSync)).toEqual([]);
    expect(others.filter((path) => !existsSync(path))).toEqual([]);
  });

  it("stay while a remaining conversation resumes the same session", async () => {
    const { home, bots, deleteThreads, logSession } = fixture();
    bots.push({ id: "scout", tasks: [{ threadId: "t1", resumeCursors: { claude: SHARED } }, { threadId: "fork", resumeCursors: { claude: SHARED } }] });
    logSession("t1", SHARED);
    const session = put(join(home, ".claude", "projects", "-work", `${SHARED}.jsonl`));
    await deleteThreads("t1");
    expect(existsSync(session)).toBe(true);
    await deleteThreads("fork");
    expect(existsSync(session)).toBe(false);
  });

  it("go from every audience's engine home on a Team Cloud", async () => {
    const sessions = (dataDir: string) => engineSessionFolders(dataDir, ["team", "member-0123456789abcdef"].map((key) => ({ HOME: join(dataDir, "engine-homes", key) })));
    let dataDirOf = "";
    const { dataDir, bots, deleteThreads } = fixture({ engineFolders: () => sessions(dataDirOf) });
    dataDirOf = dataDir;
    bots.push({ id: "scout", tasks: [{ threadId: "t1", resumeCursors: { claude: SESSION, codex: LOGGED } }, { threadId: "t2" }] });
    const team = put(join(dataDir, "engine-homes", "team", ".claude", "projects", "-work", `${SESSION}.jsonl`));
    const member = put(join(dataDir, "engine-homes", "member-0123456789abcdef", ".codex", "sessions", "2026", "11", "10", `rollout-x-${LOGGED}.jsonl`));
    await deleteThreads("t1");
    expect([existsSync(team), existsSync(member)]).toEqual([false, false]);
  });

  it("removes a Pi session, which is named by its file, only inside Pi's own folder", async () => {
    const { home, outside, bots, deleteThreads } = fixture();
    const mine = put(join(home, ".pi", "agent", "sessions", "--work--", "2026-11-10_a.jsonl"));
    const elsewhere = put(join(outside, "notes.jsonl"));
    bots.push({ id: "scout", tasks: [{ threadId: "t1", resumeCursors: { pi: mine } }, { threadId: "t2", resumeCursors: { pi: elsewhere } }, { threadId: "t3" }] });
    await deleteThreads("t1", "t2");
    expect([existsSync(mine), existsSync(elsewhere)]).toEqual([false, true]);
  });

  it("never follows a link out of an engine's folder", async () => {
    const { home, outside, bots, deleteThreads } = fixture();
    bots.push({ id: "scout", tasks: [{ threadId: "t1", resumeCursors: { claude: SESSION } }, { threadId: "t2" }] });
    const elsewhere = put(join(outside, "projects", "-work", `${SESSION}.jsonl`));
    const history = put(join(outside, "history", SESSION, "a@v1"));
    mkdirSync(join(home, ".claude"), { recursive: true });
    linkTestDirectory(join(outside, "projects"), join(home, ".claude", "projects"));
    mkdirSync(join(home, ".claude", "file-history"));
    linkTestDirectory(join(outside, "history", SESSION), join(home, ".claude", "file-history", SESSION));
    mkdirSync(join(home, ".codex"), { recursive: true });
    linkTestDirectory(join(outside, "projects"), join(home, ".codex", "sessions"));
    await deleteThreads("t1");
    expect([existsSync(elsewhere), existsSync(history)]).toEqual([true, true]);
    expect(existsSync(join(home, ".claude", "file-history", SESSION))).toBe(false);
  });

  it("never follows a link out of the data folder to an engine home", async () => {
    const sessions = (dataDir: string) => engineSessionFolders(dataDir, [{ HOME: join(dataDir, "engine-homes", "team") }]);
    let dataDirOf = "";
    const { dataDir, outside, bots, deleteThreads } = fixture({ engineFolders: () => sessions(dataDirOf) });
    dataDirOf = dataDir;
    bots.push({ id: "scout", tasks: [{ threadId: "t1", resumeCursors: { claude: SESSION } }, { threadId: "t2" }] });
    const elsewhere = put(join(outside, "claude", "projects", "-work", `${SESSION}.jsonl`));
    mkdirSync(join(dataDir, "engine-homes", "team"), { recursive: true });
    linkTestDirectory(join(outside, "claude"), join(dataDir, "engine-homes", "team", ".claude"));
    await deleteThreads("t1");
    expect(existsSync(elsewhere)).toBe(true);
  });
});

describe("a deleted bot", () => {
  it("takes its checkpoints, its box uploads and the memory layers kept beside its own folder, and keeps the files its conversations made", async () => {
    const { dataDir, bots, deleteBot, forgotten } = fixture();
    bots.push({ id: "scout", tasks: [{ threadId: "t1" }] }, { id: "scout-two", tasks: [{ threadId: "t9" }] });
    const layers = [`scout--member-${MEMBER}`, "scout--room-r1"];
    const mine = [
      put(join(dataDir, "checkpoints", "scout", "0123456789abcdef", ".git", "HEAD")),
      put(join(dataDir, "box-uploads", "scout", "t1", upload(1))),
      ...layers.flatMap((layer) => [put(join(dataDir, "workspaces", layer, "memory", "notes.md")), put(join(dataDir, "memory-journal", `${layer}.ndjson`))]),
    ];
    const others = [
      put(join(dataDir, "checkpoints", "scout-two", "0123456789abcdef", ".git", "HEAD")),
      put(join(dataDir, "task-workspaces", "scout", "t1", "report.md")),
      put(join(dataDir, "workspaces", `scout-two--member-${MEMBER}`, "memory", "notes.md")),
      put(join(dataDir, "workspaces", "scout-two", "memory", "notes.md")),
      put(join(dataDir, "memory-journal", "scout-two.ndjson")),
    ];
    await deleteBot("scout");
    expect(mine.filter(existsSync)).toEqual([]);
    expect(others.filter((path) => !existsSync(path))).toEqual([]);
    expect(forgotten.sort()).toEqual([...layers].sort());
  });

  it("leaves its checkpoints in place until no git is running on them, then takes them", async () => {
    let quiet = () => {};
    const asked: string[] = [];
    const { dataDir, bots, deleteBot } = fixture({ checkpointsQuiet: (botId) => { asked.push(botId); return new Promise<void>((done) => { quiet = done; }); } });
    bots.push({ id: "scout", tasks: [{ threadId: "t1" }] });
    const checkpoint = put(join(dataDir, "checkpoints", "scout", "0123456789abcdef", ".git", "HEAD"));
    const uploaded = put(join(dataDir, "box-uploads", "scout", "t1", upload(1)));
    await deleteBot("scout");
    await Promise.resolve();
    expect(asked).toEqual(["scout"]);
    expect([existsSync(checkpoint), existsSync(uploaded)]).toEqual([true, false]);
    quiet();
    await vi.waitFor(() => expect(existsSync(checkpoint)).toBe(false));
  });

  it("never follows a link out of the data folder", async () => {
    const { dataDir, outside, bots, deleteBot } = fixture();
    bots.push({ id: "scout", tasks: [{ threadId: "t1" }] });
    const checkpoint = put(join(outside, "checkpoints", "scout", "repo", "HEAD"));
    const layer = put(join(outside, "layer", "memory", "notes.md"));
    linkTestDirectory(join(outside, "checkpoints"), join(dataDir, "checkpoints"));
    mkdirSync(join(dataDir, "workspaces"), { recursive: true });
    linkTestDirectory(join(outside, "layer"), join(dataDir, "workspaces", `scout--member-${MEMBER}`));
    await deleteBot("scout");
    expect([existsSync(checkpoint), existsSync(layer)]).toEqual([true, true]);
    expect(existsSync(join(dataDir, "workspaces", `scout--member-${MEMBER}`))).toBe(false);
  });
});

describe("the conversation folders' cleanup", () => {
  it("is handed the deleted conversations, the folders they worked in and the deleted bots, and a failure there stays inside it", async () => {
    const calls: unknown[] = [];
    const { bots, deleteThreads, deleteBot, warnings, say } = fixture({ folders: {
      conversationsGone: (ids, workedIn) => { calls.push(["threads", [...ids], [...(workedIn ?? [])]]); throw new Error("busy disk"); },
      botGone: (botId) => { calls.push(["bot", botId]); },
    } });
    bots.push({ id: "scout", tasks: [{ threadId: "t1", cwd: "/data/task-workspaces/scout/t0" }, { threadId: "t2" }] });
    say("t1", upload(1));
    await deleteThreads("t1");
    await deleteBot("scout");
    expect(calls).toEqual([["threads", ["t1"], ["/data/task-workspaces/scout/t0"]], ["threads", ["t2"], []], ["bot", "scout"]]);
    expect(warnings.filter((line) => line.includes("busy disk"))).toHaveLength(2);
  });
});

describe("a cleanup that fails", () => {
  it("is logged, never thrown into the delete, and the rest still goes", async () => {
    const { dataDir, home, bots, say, deleteThreads, warnings } = fixture({ deleteAttachments: () => { throw new Error("disk is read-only"); } });
    bots.push({ id: "scout", tasks: [{ threadId: "t1", resumeCursors: { claude: SESSION } }, { threadId: "t2" }] });
    say("t1", upload(1));
    const session = put(join(home, ".claude", "projects", "-work", `${SESSION}.jsonl`));
    const box = put(join(dataDir, "box-uploads", "scout", "t1", upload(1)));
    await expect(deleteThreads("t1")).resolves.toBeUndefined();
    expect(warnings).toEqual([`delete leftovers: the upload ${upload(1)} stayed behind: disk is read-only`]);
    expect([existsSync(session), existsSync(box)]).toEqual([false, false]);
  });

  it("is logged when the conversation cannot be read before it goes", () => {
    const { messages, store, warnings } = fixture();
    messages.set("t1", [{ toJSON() { throw new Error("unreadable"); } }]);
    expect(() => store.threadsGoing(["t1"])).not.toThrow();
    expect(warnings).toEqual(["delete leftovers: leftovers of t1 stayed behind: unreadable"]);
  });
});

describe("the helpers", () => {
  it("removes only what is plainly under its root", () => {
    const { dataDir, outside } = fixture();
    const inside = put(join(dataDir, "a", "b", "file"));
    const out = put(join(outside, "file"));
    linkTestDirectory(outside, join(dataDir, "link"));
    expect(plainlyUnder(dataDir, inside)).toBe(true);
    expect(plainlyUnder(dataDir, dataDir)).toBe(false);
    expect(plainlyUnder(dataDir, out)).toBe(false);
    expect(plainlyUnder(dataDir, join(dataDir, "a", "..", "..", "outside", "file"))).toBe(false);
    expect(removeUnder(dataDir, join(dataDir, "link", "file"))).toBe(false);
    expect(existsSync(out)).toBe(true);
    expect(removeUnder(dataDir, join(dataDir, "link"))).toBe(true);
    expect(existsSync(out)).toBe(true);
    expect(removeUnder(dataDir, inside)).toBe(true);
    expect(removeUnder(dataDir, inside)).toBe(false);
  });

  it("removes a memory layer and nothing that is not one", () => {
    const { dataDir } = fixture();
    const records = { journalFile: (layer: string) => join(dataDir, "memory-journal", `${layer}.ndjson`), forget: () => {} };
    const own = put(join(dataDir, "workspaces", "scout", "memory", "notes.md"));
    const layer = put(join(dataDir, "workspaces", "scout--room-r1", "memory", "notes.md"));
    removeMemoryLayer(dataDir, "scout", records);
    removeMemoryLayer(dataDir, "scout--room-r1", records);
    expect([existsSync(own), existsSync(layer)]).toEqual([true, false]);
  });

  it("finds each engine's folder from the environment its instance runs with", () => {
    const { dataDir, home } = fixture();
    for (const kind of ["chatgpt-plan", "codex-own"]) mkdirSync(join(dataDir, "engine-accounts", kind, "abc", "codex"), { recursive: true });
    const work = instanceEnvironment({ HOME: home }, { config: { configDir: "~/.claude-work" } });
    const endpoint = instanceEnvironment({ HOME: home }, { environment: { CODEX_HOME: join(dataDir, "providers", "relay") } });
    expect(instanceEnvironment({ HOME: home }, { config: { configDir: "relative" } }).CLAUDE_CONFIG_DIR).toBeUndefined();
    expect(engineSessionFolders(dataDir, [{ HOME: home }, work, endpoint, {}])).toEqual({
      claude: [join(home, ".claude"), join(home, ".claude-work")],
      codex: [join(home, ".codex"), join(dataDir, "providers", "relay"), join(dataDir, "engine-accounts", "chatgpt-plan", "abc", "codex"),
        join(dataDir, "engine-accounts", "codex-own", "abc", "codex")],
      pi: [join(home, ".pi", "agent")],
    });
  });
});

describe("the tables of a deleted bot, room or subject", () => {
  const LAYERS = ["scout", "scout--room-r1", "scout--subject-t9", "scout--subject-l1", `scout--member-${MEMBER}`, "other", "other--room-r1"];
  /** bots/<layer> for each, with `scout` talking in t9 and t1, `other` beside it, and the room r1. */
  function tables(env: NodeJS.ProcessEnv, noted?: string[], rooms: Array<{ id: string; threadId?: string }> = [{ id: "r1", threadId: "g1" }], lines?: DeleteLeftoversDeps["lines"]) {
    const dataDir = mkdtempSync(join(tmpdir(), "dmz-delete-tables-"));
    made.push(dataDir);
    for (const layer of LAYERS) put(join(dataDir, "bots", layer, "sheet.json"), "{}");
    if (noted) put(join(dataDir, "data-cleanup.json"), JSON.stringify({ version: 1, layers: noted }));
    const bots: Bot[] = [{ id: "scout", tasks: [{ threadId: "t9" }, { threadId: "t1" }] }, { id: "other", tasks: [] }];
    let listener: (change: { type: string; threadId?: string; botId?: string; groupId?: string }) => void = () => {};
    const forgotten: string[] = [];
    const leftovers = createDeleteLeftovers({
      dataDir,
      store: { get bots() { return bots; }, get groups() { return rooms; }, messagesFor: () => [], onChange: (added) => { listener = added; }, threadsGoing: () => {} },
      references: createAttachmentReferences({ rows: rowsOfConversations(new Map()) }),
      keptAttachments: () => new Set(),
      deleteAttachments: () => {},
      engineFolders: () => engineSessionFolders(dataDir, []),
      layers: { journalFile: (layer) => join(dataDir, "memory-journal", `${layer}.ndjson`), forget: () => {} },
      ...(lines ? { lines } : {}),
      data: { env, engine: { withClosed: async (_layer, work) => { await work(); return true; } }, sheets: { forget: (layer) => { forgotten.push(layer); } } },
      defer: () => {},
      warn: () => {},
    });
    const left = () => LAYERS.filter((layer) => existsSync(join(dataDir, "bots", layer)));
    return { bots, rooms, left, forgotten, leftovers, say: (change: Parameters<typeof listener>[0]) => { listener(change); return leftovers.flush(); } };
  }
  const on = {};

  it("goes for a deleted room, of every bot", async () => {
    const one = tables(on);
    one.rooms.splice(0);
    await one.say({ type: "group.deleted", groupId: "r1" });
    expect(one.left()).toEqual(LAYERS.filter((layer) => !layer.endsWith("--room-r1")));
  });

  it("goes for a deleted subject conversation, and stays for a person's", async () => {
    const one = tables(on);
    one.bots[0]!.tasks = [];
    await one.say({ type: "thread.deleted", threadId: "t1", botId: "scout" });
    expect(one.left()).toEqual(LAYERS);
    await one.say({ type: "thread.deleted", threadId: "t9", botId: "scout" });
    expect(one.left()).toEqual(LAYERS.filter((layer) => layer !== "scout--subject-t9"));
  });

  it("goes with the last conversation of a line, and stays while the line is there", async () => {
    let left = 2;
    const one = tables(on, undefined, undefined, { forget: () => (--left ? null : "t9"), has: (line) => line === "t9" && left > 0 });
    one.bots[0]!.tasks = [];
    await one.say({ type: "thread.deleted", threadId: "a", botId: "scout" });
    expect(one.left()).toEqual(LAYERS);
    await one.say({ type: "thread.deleted", threadId: "b", botId: "scout" });
    expect(one.left()).toEqual(LAYERS.filter((layer) => layer !== "scout--subject-t9"));
  });

  it("at the start, a noted line's stays while the line is there", async () => {
    const at = (has: boolean) => tables(on, ["scout--subject-l1"], undefined, { forget: () => null, has: () => has });
    const kept = at(true), gone = at(false);
    await vi.waitFor(() => expect(gone.left()).toEqual(LAYERS.filter((layer) => layer !== "scout--subject-l1")));
    expect(kept.left()).toEqual(LAYERS);
  });

  it("goes for a deleted bot, every layer of it", async () => {
    const one = tables(on);
    one.bots.shift();
    await one.say({ type: "bot.deleted", botId: "scout" });
    expect(one.left()).toEqual(["other", "other--room-r1"]);
  });

  it("is finished at start for what was noted", async () => {
    const one = tables(on, ["scout--room-r1", "other--room-r1"], []);
    await vi.waitFor(() => expect(one.left()).toEqual(LAYERS.filter((layer) => !layer.endsWith("--room-r1"))));
  });

  it("stays, every one of them, while the switch is off", async () => {
    const one = tables({ DMZ_DATA_CLEANUP: "off" }, ["scout--room-r1"], []);
    one.bots.splice(0);
    await one.say({ type: "group.deleted", groupId: "r1" });
    await one.say({ type: "bot.deleted", botId: "scout" });
    await one.say({ type: "thread.deleted", threadId: "t9" });
    expect(one.left()).toEqual(LAYERS);
    expect(one.forgotten).toEqual([]);
  });
});

describe("a conversation that stays, whose words are being cut", () => {
  const claude = (home: string, session: string) => put(join(home, ".claude", "projects", "work", `${session}.jsonl`), "words");
  function cutting(over: Partial<DeleteLeftoversDeps> = {}) {
    const made = fixture(over);
    const { dataDir, home, bots, say, logSession } = made;
    bots.push({ id: "scout", tasks: [{ threadId: "t1", resumeCursors: { claude: SESSION, other: SHARED } }, { threadId: "t2", resumeCursors: { claude: SHARED } }] });
    say("t1", upload(1));
    logSession("t1", LOGGED);
    put(join(dataDir, "native", "t1.ndjson"), "words");
    put(join(dataDir, "events", "t2.ndjson"), "words");
    const files = { own: claude(home, SESSION), logged: claude(home, LOGGED), shared: claude(home, SHARED) };
    const records = ["events/t1.ndjson", "native/t1.ndjson", "events/t2.ndjson"].map((name) => join(dataDir, name));
    return { ...made, files, records };
  }

  it("loses the engine's sessions and the records, and keeps its rows, its uploads and what another resumes", () => {
    const { leftovers, files, records, messages, stored } = cutting();
    expect(leftovers.forgetSessions([{ botId: "scout", threadId: "t1" }])).toBe(true);
    expect([existsSync(files.own), existsSync(files.logged), existsSync(files.shared)]).toEqual([false, false, true]);
    expect(records.map((file) => existsSync(file))).toEqual([false, false, true]);
    expect([messages.has("t1"), stored(upload(1))]).toEqual([true, true]);
  });

  it("keeps the records while an engine's files will not go, which are what names them", () => {
    const { leftovers, records, warnings } = cutting({ engineFolders: () => { throw new Error("not reachable"); } });
    expect(leftovers.forgetSessions([{ botId: "scout", threadId: "t1" }])).toBe(false);
    expect(records.map((file) => existsSync(file))).toEqual([true, true, true]);
    expect(warnings).not.toEqual([]);
  });
});

describe("a deleted conversation's Codex words", () => {
  it.skipIf(process.platform === "win32")("removes nothing through a Codex home that is a link, not even the session's own rollout", async () => {
    const { home, bots, deleteThreads } = fixture();
    const elsewhere = join(dirname(home), "elsewhere");
    const rollout = put(join(elsewhere, "sessions", `rollout-2026-11-10T10-00-00-${SESSION}.jsonl`));
    symlinkSync(elsewhere, join(home, ".codex"));
    bots.push({ id: "scout", tasks: [{ threadId: "t1", resumeCursors: { codex: SESSION } }] });
    await deleteThreads("t1");
    expect(existsSync(rollout)).toBe(true);
  });

  it("counts no other engine's session among those it could not tell about", async () => {
    const cli = fileURLToPath(new URL("../testing/fake-codex-app-server.ts", import.meta.url));
    chmodSync(cli, 0o755);
    const { dataDir, home, bots, deleteThreads, leftovers } = fixture({ codexClis: () => [{ cli }] });
    const other = "33333333-3333-4333-8333-333333333333";
    put(join(home, ".codex", "future_board_1.sqlite"), "");
    put(join(dataDir, "events", "t2.ndjson"), `${JSON.stringify({ type: "session.started", provider: "codex", threadId: "t2", sessionId: SESSION })}\n`);
    put(join(dataDir, "events", "t3.ndjson"), `${JSON.stringify({ type: "session.started", provider: "claudeAgent", threadId: "t3", sessionId: other })}\n`);
    bots.push({ id: "scout", tasks: [{ threadId: "t2", resumeCursors: {} }, { threadId: "t3", resumeCursors: {} }] });
    await deleteThreads("t2", "t3");
    await leftovers.codex.idle();
    leftovers.codex.stop();
    const { pending } = JSON.parse(readFileSync(join(dataDir, "codex-pending-delete.json"), "utf8")) as { pending: Array<{ conversation: string }> };
    expect(pending.map((one) => one.conversation)).toEqual(["t2"]);
  });

  it("leave the engine's own databases, not only its rollout", async () => {
    const cli = fileURLToPath(new URL("../testing/fake-codex-app-server.ts", import.meta.url));
    chmodSync(cli, 0o755);
    const words = "the-deleted-words-".repeat(40);
    const { home, bots, deleteThreads, leftovers } = fixture({ codexClis: () => [{ cli }] });
    const codex = join(home, ".codex");
    put(join(codex, "sessions", "2026", "11", "10", `rollout-2026-11-10T10-00-00-${SESSION}.jsonl`));
    const db = new DatabaseSync(join(codex, "state_5.sqlite"));
    db.exec("PRAGMA journal_mode = WAL; CREATE TABLE threads (id TEXT PRIMARY KEY, first_user_message TEXT)");
    db.prepare("INSERT INTO threads VALUES (?, ?)").run(SESSION, words);
    db.close();
    bots.push({ id: "scout", tasks: [{ threadId: "t1", resumeCursors: { codex: SESSION } }] });
    await deleteThreads("t1");
    await leftovers.codex.idle();
    leftovers.codex.stop();
    expect(readdirSync(codex).filter((name) => name.startsWith("state_5")).some((name) => readFileSync(join(codex, name)).includes(words))).toBe(false);
  });
});
