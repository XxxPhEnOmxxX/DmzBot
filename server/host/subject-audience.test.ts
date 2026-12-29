// The conversation an entry channel opens for one subject (ADR 0020, item 7): whoever uses the bot reads it, and a turn
// in it reaches that subject alone.
import { mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { audienceHome } from "../engine-homes/layout.ts";
import { type Viewer, VisibleSet } from "../bot-visibility.ts";
import { createDataLayer } from "../data/layer.ts";
import { personKeyOf } from "../person-key.ts";
import type { TaskRecord } from "../store.ts";
import type { LineOrigin } from "../work-lines/lines.ts";
import { createCloudTeamHost } from "./cloud-team-host.ts";
import { createTeamBoxScope } from "./team-box-scope.ts";

const [OWNER, CHATS, VIEWS, MANAGES, NONE] = ["owner", "chats", "views", "manages", "none"].map(personKeyOf) as [string, string, string, string, string];
const channel = (threadId: string) => ({ threadId, openedBy: { kind: "channel", botId: "support", name: "Support", at: 1 } }) as unknown as TaskRecord;

const setup = (lines?: { keyOf(threadId: string): string | null; botOf(key: string): string | undefined; originOf?(key: string): LineOrigin | undefined }) => {
  const support = { id: "support", threadId: "main", createdBy: OWNER, visibility: { people: [OWNER, CHATS, VIEWS] }, access: { everyone: "none", people: { [CHATS]: "chat", [VIEWS]: "view" } },
    tasks: [{ threadId: "main" }, { threadId: "private" }, channel("subject-a"), channel("subject-b"),
      { threadId: "work-a", openedBy: { kind: "work", botId: "support", name: "Support", at: 1, threadId: "subject-a" } }] as TaskRecord[] };
  const own = { id: "own", threadId: "own-main", createdBy: OWNER, defaultBot: { person: OWNER }, tasks: [channel("own-subject")] };
  const bots = [support, own];
  const room = { id: "hall", threadId: "room", memberIds: ["support"] };
  const starters = new Map([["main", OWNER], ["private", CHATS]]);
  const host = createCloudTeamHost({
    dataDir: mkdtempSync(join(tmpdir(), "dmz-subject-")), starters, ...(lines ? { lines } : {}), markers: new Set(["nobody"]), nobody: "nobody",
    store: { bots: bots as never, groupByThread: (id) => (id === "room" ? room : undefined), botByThread: (id) => bots.find((bot) => bot.threadId === id || bot.tasks.some((task) => task.threadId === id)) as never },
  });
  const sees = (person: string, extra: { manages?: true } = {}) => {
    const viewer: Viewer = { kind: "member", person, ...extra };
    return new VisibleSet(bots as never, [room], viewer, undefined, host.audiencesFor(viewer));
  };
  return { host, support, bots, starters, sees };
};

describe("who reads a subject's conversation", () => {
  it("nobody, by any way that does not record it, when its line is a contact's or a group's", () => {
    for (const [origin, seen] of [["item", true], ["contact", false], ["group", false]] as const) {
      const { sees } = setup({ keyOf: (thread) => (thread.startsWith("subject") ? "line" : thread), botOf: () => "support", originOf: () => origin });
      expect([CHATS, OWNER].map((person) => [sees(person).thread("subject-a"), sees(person).thread("work-a"), sees(person).seesAudience("support", "subject:line")])).toEqual([[seen, seen, seen], [seen, seen, seen]]);
    }
  });
  it("whoever chats with the bot or edits it", () => {
    const { sees } = setup();
    expect([CHATS, OWNER].map((person) => sees(person).thread("subject-a"))).toEqual([true, true]);
  });
  it("not who only sees the bot, only manages bots, or has no access to it", () => {
    const { sees } = setup();
    expect([sees(VIEWS), sees(MANAGES, { manages: true }), sees(VIEWS, { manages: true }), sees(NONE)].map((set) => set.thread("subject-a"))).toEqual([false, false, false, false]);
  });
  it("stops at once for who loses the bot, or drops to seeing it", () => {
    const { support, sees } = setup();
    expect(sees(CHATS).thread("subject-a")).toBe(true);
    support.access.people[CHATS] = "view";
    expect(sees(CHATS).thread("subject-a")).toBe(false);
  });
  it("stays so when somebody is recorded on it", () => {
    const { starters, sees } = setup();
    starters.set("subject-a", OWNER);
    expect(sees(CHATS).thread("subject-a")).toBe(true);
  });
  it("is nobody's on a person's own DmzBot, which cannot be a destination", () => {
    const { sees } = setup();
    expect([OWNER, CHATS].map((person) => sees(person).thread("own-subject"))).toEqual([false, false]);
  });
  it("changes no private or room conversation", () => {
    const { host, sees } = setup();
    expect([sees(CHATS).thread("private"), sees(OWNER).thread("private"), sees(MANAGES, { manages: true }).thread("private")]).toEqual([true, false, false]);
    expect([host.audienceOf("private"), host.audienceOf("room")]).toEqual([`member:${CHATS}`, "room:hall"]);
  });
});

describe("what a turn in a subject's conversation reaches", () => {
  it("its own subject and the work it opened, and no other conversation", () => {
    const { host } = setup();
    const all = ["subject-a", "work-a", "subject-b", "private", "main", "room"];
    expect(all.filter(host.readableFrom("subject-a"))).toEqual(["subject-a", "work-a"]);
    expect(all.filter(host.readableFrom("subject-b"))).toEqual(["subject-b"]);
    for (const other of ["private", "main", "room"]) expect(all.slice(0, 3).filter(host.readableFrom(other))).toEqual([]);
  });
  it("notes, files and tables of its own subject", () => {
    const { host } = setup();
    const data = createDataLayer({ audienceOf: host.audienceOf, nobody: "nobody" });
    expect(host.memoryIds("support", "subject-a").filter((id) => host.memoryIds("support", "subject-b").includes(id)), "only the bot's shared notes").toEqual(["support"]);
    expect(data.of("support", "subject-a").id).not.toBe(data.of("support", "subject-b").id);
    expect(data.of("support", "subject-a").scope).not.toBe(data.of("support", "subject-b").scope);
  });
  it("its own folder alone in a process the bot's conversations share", () => {
    const { host, bots } = setup();
    const scope = createTeamBoxScope({ audienceOf: host.audienceOf, bots: () => bots });
    expect(scope({ threadId: "subject-a", botId: "support", sharedProcess: true })?.threads).toEqual({ rw: ["subject-a", "work-a"], ro: [] });
    expect(scope({ threadId: "private", botId: "support", sharedProcess: true })?.threads).toEqual({ rw: ["private"], ro: [] });
  });
  it("engine session files of its own subject", () => {
    const { host } = setup();
    expect(audienceHome("/data", host.audienceOf("subject-a"))).not.toBe(audienceHome("/data", host.audienceOf("subject-b")));
  });
});

describe("two conversations of one line", () => {
  const LINE: Record<string, string> = { "subject-a": "line-1", "subject-c": "line-1", "subject-b": "line-2" };
  const lined = () => {
    const one = setup({ keyOf: (threadId) => LINE[threadId] ?? threadId, botOf: (key) => (key.startsWith("line-") ? "support" : undefined) });
    one.support.tasks.push(channel("subject-c"), channel("unlined"));
    return one;
  };
  it("have one audience, memory, tables and engine home, which no other line of the bot shares", () => {
    const { host } = lined(), data = createDataLayer({ audienceOf: host.audienceOf, nobody: "nobody" });
    const of = (threadId: string) => [host.audienceOf(threadId), ...host.memoryIds("support", threadId), data.of("support", threadId).id, data.of("support", threadId).scope, audienceHome("/data", host.audienceOf(threadId))];
    expect(of("subject-c")).toEqual(of("subject-a"));
    expect(of("subject-a").filter((one) => of("subject-b").includes(one)), "only the bot's shared notes").toEqual(["support"]);
    expect(host.audienceOf("unlined"), "with no line, it is named by itself").toBe("subject:unlined");
  });
  it("read each other, and no other line of the bot", () => {
    const { host } = lined(), all = ["subject-a", "subject-c", "subject-b", "unlined", "private"];
    expect(all.filter(host.readableFrom("subject-c"))).toEqual(["subject-a", "subject-c"]);
    expect(all.filter(host.readableFrom("subject-b"))).toEqual(["subject-b"]);
  });
  it("are read by the same people as before lines", () => {
    const { sees } = lined();
    for (const threadId of ["subject-a", "subject-c", "unlined"]) {
      expect([sees(CHATS), sees(OWNER), sees(VIEWS), sees(MANAGES, { manages: true }), sees(NONE)].map((set) => set.thread(threadId)), threadId).toEqual([true, true, false, false, false]);
    }
  });
  it("are nobody's, and take no turn, while the lines cannot be read; every other conversation goes on", () => {
    const { host, sees } = setup({ keyOf: () => null, botOf: () => undefined });
    expect([host.audienceOf("subject-a"), sees(OWNER).thread("subject-a")]).toEqual(["member:nobody", false]);
    expect(["subject-a", "work-a", "private", "main", "room"].filter(host.lineUnread)).toEqual(["subject-a", "work-a"]);
    expect(["subject-a", "work-a"].filter(lined().host.lineUnread)).toEqual([]);
  });
});

describe("work a subject's turn opens on another bot", () => {
  it("is read by whoever chats with the subject's bot and reads the other one", () => {
    const { bots, sees } = setup();
    const other = { id: "ledger", threadId: "ledger-main", createdBy: OWNER, visibility: { people: [CHATS, NONE] }, access: { everyone: "none", people: { [CHATS]: "view", [NONE]: "chat" } },
      tasks: [{ threadId: "ledger-work", openedBy: { kind: "work", botId: "support", name: "Support", at: 1, threadId: "subject-a" } }] as TaskRecord[] };
    bots.push(other as never);
    expect([CHATS, NONE, VIEWS].map((person) => sees(person).thread("ledger-work"))).toEqual([true, false, false]);
    other.visibility = { people: [NONE] };
    expect(sees(CHATS).thread("ledger-work"), "without the other bot").toBe(false);
  });
});

describe("a subject's conversation as it starts", () => {
  it("records nobody on it, the bot's owner included", () => {
    const { host, starters, support } = setup();
    host.threadStarted(support as never, "subject-a", {});
    expect(starters.has("subject-a")).toBe(false);
  });
  // channel-queue.ts names a room's queued message so, not who opened a conversation. An AutomationSource names what the
  // authority pauses: only those words are left out, so the file that has one is still read for the rest. demand-wakes.ts
  // opens the next session of a line of an item, a contact or a group: unmarked, that one would be the bot owner's.
  // messenger-trigger.ts is the entry of a channel's triggers (2026-12-27-99), whose conversations are of no person either.
  it("is opened by the entry channel's own module and the wake of its line alone", () => {
    const root = join(import.meta.dirname, "..", "..");
    const sources = ["server", "shared", "packages/phone-protocol/src"].flatMap((folder) => readdirSync(join(root, folder), { recursive: true, encoding: "utf8" }).map((file) => join(root, folder, file)))
      .filter((file) => file.endsWith(".ts") && !/\.(?:test|node-test)\.ts$/.test(file) && !file.includes("node_modules"));
    expect(sources.length).toBeGreaterThan(500);
    expect(sources.filter((file) => /\bkind: ?["'`]channel["'`]/.test(readFileSync(file, "utf8").replace(/: AutomationSource = \{\s*kind: "channel",/, "")
      // What a demand came from (demands/lifecycle.ts), which opens no conversation.
      .replace(/line\.session \? \{ kind: "channel", ref: line\.id \}/, "")
      // A channel drawn in the Studio (studio/channels.ts).
      .replace(/out\.nodes\.push\(\{ id: node, kind: "channel",/, ""))).map((file) => file.slice(root.length + 1)).sort()).toEqual(["server/channel-queue.ts", "server/host/demand-wakes.ts", "server/host/event-channel-thread.ts", "server/host/messenger-trigger.ts"]);
  });
});
