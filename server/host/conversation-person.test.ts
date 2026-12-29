// Whose a conversation nobody opened is, on a server: written on it as it starts, so a later owner does not get it.
import { describe, expect, it } from "vitest";

import { BOT_MANAGERS_KEY } from "../audience.ts";
import { CLOUD_NOBODY_KEY, CLOUD_OUTSIDE_KEY } from "../cloud-sharing.ts";
import { personKeyOf } from "../person-key.ts";
import type { BotRecord, TaskRecord } from "../store.ts";
import { createConversationPerson } from "./conversation-person.ts";

const ANA = personKeyOf("user-ana"), BETO = personKeyOf("user-beto");

function world() {
  const starters = new Map<string, string>();
  const bot = { id: "scout", threadId: "main", createdBy: ANA, tasks: [] as TaskRecord[] } as unknown as BotRecord;
  const rooms = new Map([["hall", "r1"]]);
  const persons = createConversationPerson({
    starters: { get: (id) => starters.get(id), set: (id, person) => { if (!starters.has(id)) starters.set(id, person); } },
    roomOf: (id) => rooms.get(id), botOf: (id) => (bot.tasks!.some((task) => task.threadId === id) ? bot : null),
    markers: new Set([CLOUD_NOBODY_KEY, CLOUD_OUTSIDE_KEY]), nobody: CLOUD_NOBODY_KEY,
  });
  const open = (threadId: string, openedBy?: TaskRecord["openedBy"], copiedFrom?: string) => {
    bot.tasks!.unshift({ threadId, ...(openedBy ? { openedBy } : {}) } as TaskRecord);
    persons.started(bot, threadId, copiedFrom ? { copiedFrom } : {});
  };
  return { starters, bot, rooms, persons, open };
}
const by = (threadId?: string, parentThreadId?: string) => ({ botId: "fox", name: "Fox", at: 1, ...(threadId ? { threadId } : {}), ...(parentThreadId ? { parentThreadId } : {}) });

describe("a conversation nobody opened", () => {
  it("is the bot's owner's when it starts, and stays theirs when the bot changes hands", () => {
    const { bot, persons, open } = world();
    open("run");
    bot.reportsTo = BETO;
    open("later");
    expect([persons.audienceOf("run"), persons.audienceOf("later")]).toEqual([`member:${ANA}`, `member:${BETO}`]);
  });

  it("is whoever made the bot's, for its first one, though someone else looks after it", () => {
    const { bot, persons } = world();
    bot.reportsTo = BETO;
    bot.tasks!.push({ threadId: "main" } as TaskRecord);
    persons.started(bot, "main", { first: true });
    expect(persons.audienceOf("main")).toBe(`member:${ANA}`);
  });

  it("leaves one a person opened to that person", () => {
    const { starters, persons, open } = world();
    starters.set("his", BETO);
    open("his");
    expect(persons.audienceOf("his")).toBe(`member:${BETO}`);
  });

  it("follows the room or the conversation a bot opened it from, and is nobody's once that is gone", () => {
    const { starters, rooms, persons, open } = world();
    starters.set("chat", BETO);
    open("chat");
    open("lane", by("hall"));
    open("side", by(undefined, "chat"));
    expect([persons.audienceOf("lane"), persons.audienceOf("side")]).toEqual(["room:r1", `member:${BETO}`]);
    rooms.delete("hall");
    expect(persons.audienceOf("lane")).toBe(`member:${CLOUD_NOBODY_KEY}`);
  });

  it("is the owner's when a bot opened it from no conversation", () => {
    const { persons, open } = world();
    open("notices", by());
    expect(persons.audienceOf("notices")).toBe(`member:${ANA}`);
  });

  it("is nobody's on a bot with no owner, and whoever manages bots' once it has one, never the owner's", () => {
    const { bot, persons, open } = world();
    delete bot.createdBy;
    open("run");
    expect(persons.audienceOf("run")).toBe(`member:${CLOUD_NOBODY_KEY}`);
    bot.reportsTo = BETO;
    expect(persons.audienceOf("run")).toBe(`member:${BOT_MANAGERS_KEY}`);
  });

  it("takes the person of the one it is copied from, a room's work staying out of the owner's", () => {
    const { starters, persons, open } = world();
    starters.set("chat", BETO);
    open("chat");
    open("copy", undefined, "chat");
    open("lane", by("hall"));
    open("lane copy", undefined, "lane");
    expect([persons.audienceOf("copy"), persons.audienceOf("lane copy")]).toEqual([`member:${BETO}`, `member:${CLOUD_NOBODY_KEY}`]);
  });
});

it("of an outside contact is no person's: of its line alone, like an entry channel's", () => {
  for (const kind of ["channel", "contact"] as const) {
    const { open, persons, starters } = world();
    open("talk", { botId: "scout", name: "Scout", at: 1, kind });
    expect(starters.get("talk"), kind).toBeUndefined();
    expect(persons.audienceOf("talk"), kind).toBe("subject:talk");
  }
});

it("that a bot handed on from a line is of the line it was given, and still comes from the first one", () => {
  const { bot, persons: plain } = world(), lines = new Map([["talk", "line-a"], ["work", "line-b"], ["again", "line-c"]]), roots = new Map([["work", "line-a"], ["again", "line-a"]]);
  const persons = createConversationPerson({
    starters: { get: (id) => (id === "work" ? ANA : undefined) }, roomOf: () => undefined, botOf: (id) => (bot.tasks!.some((task) => task.threadId === id) ? bot : null),
    markers: new Set([CLOUD_NOBODY_KEY, CLOUD_OUTSIDE_KEY]), nobody: CLOUD_NOBODY_KEY, lineOf: (id) => lines.get(id) ?? id, rootOf: (id) => roots.get(id) ?? null,
  });
  bot.tasks!.push({ threadId: "talk", openedBy: { botId: "scout", name: "Scout", at: 1, kind: "channel" } } as TaskRecord, { threadId: "work", openedBy: { ...by("talk"), kind: "work" } } as TaskRecord,
    { threadId: "again", openedBy: { ...by("work"), kind: "work" } } as TaskRecord, { threadId: "plain", openedBy: { ...by("talk"), kind: "work" } } as TaskRecord);
  expect(["talk", "work", "again", "plain"].map(persons.audienceOf)).toEqual(["subject:line-a", "subject:line-b", "subject:line-c", "subject:line-a"]);
  expect(["talk", "work", "again", "plain"].map(persons.sourceOf)).toEqual(Array(4).fill("subject:line-a"));
  expect(plain.sourceOf("plain"), "without lines, as its audience").toBe(plain.audienceOf("plain"));
});
