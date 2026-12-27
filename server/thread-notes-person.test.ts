// Server mode: a person's conversations with a bot keep their own notes, and each person's main one is theirs alone
// (2026-12-17-02).
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { isForgotten, rememberForgotten } from "./profile-learned.ts";
import { createThreadNotesHome, createThreadScope, readThreadNotes, scopedMemoryUpdate, threadNotesPrompt, threadSaveTarget, updateThreadNotes } from "./thread-notes.ts";
import { layerId, subjectAudience } from "./audience.ts";
import { createMemoryWritePolicy } from "./memory-write-policy.ts";
import { ensureWorkspace, loadMemory, memoryRulesPrompt, workspaceDir } from "./workspace.ts";

const PEOPLE: Record<string, string> = { "bia-first": "p_bia", "ana-first": "p_ana", "ana-second": "p_ana", "bia-second": "p_bia", "ana-run": "p_ana", "ana-room": "p_ana" };
const tasks = [
  { threadId: "bia-first", createdAt: 1 },
  { threadId: "ana-first", createdAt: 2 },
  { threadId: "ana-second", createdAt: 3 },
  { threadId: "bia-second", createdAt: 4 },
  { threadId: "ana-run", createdAt: 5, routineRunId: "r1" },
  { threadId: "ana-room", createdAt: 6 },
  { threadId: "nobodys", createdAt: 7 },
];
const scope = (chosen?: string) => createThreadScope({
  tasks: () => tasks, chosen: () => chosen, room: (id) => id === "ana-room", routineRun: (id) => id === "ana-run",
  personOf: (threadId) => PEOPLE[threadId] ?? null,
} as Parameters<typeof createThreadScope>[0]);

describe("which of a person's conversations keep their own notes", () => {
  it("is every one of theirs but their own main one, whatever other people opened before it", () => {
    const scoped = scope();
    expect(["ana-first", "bia-first"].map((id) => scoped("b", id))).toEqual([false, false]);
    expect(["ana-second", "bia-second"].map((id) => scoped("b", id))).toEqual([true, true]);
  });

  it("never lets one person's choice of main move another's", () => {
    const scoped = scope("bia-second");
    expect([scoped("b", "bia-first"), scoped("b", "bia-second")]).toEqual([true, false]);
    expect([scoped("b", "ana-first"), scoped("b", "ana-second")]).toEqual([false, true]);
  });

  it("leaves routine runs, rooms and conversations that are nobody's on the bot's memory", () => {
    const scoped = scope();
    expect(["ana-run", "ana-room", "nobodys", "elsewhere"].map((id) => scoped("b", id))).toEqual([false, false, false, false]);
  });
});

describe("where a conversation's notes live", () => {
  const home = (allowed: boolean) => createThreadNotesHome({ personOf: (id) => PEOPLE[id] ?? null, allowed: () => allowed, layer: (botId, threadId) => `${botId}--member-${PEOPLE[threadId]}` });

  it("is the person's layer while they may see the conversation, and nowhere once they may not", () => {
    expect(home(true)("b", "ana-second")).toBe("b--member-p_ana");
    expect(home(false)("b", "ana-second")).toBeNull();
    expect(home(true)("b", "nobodys")).toBeNull();
    expect(threadSaveTarget(null, "ana-second", true, "append")).toBeNull();
  });

  it("still forgets from the notes a conversation kept before it became the main one, and saves nothing new there", () => {
    const layer = "notes-layer--member-p_ana";
    ensureWorkspace(layer);
    updateThreadNotes(layer, "ana-second", { action: "append", text: "The Meadow clause" });
    expect(threadSaveTarget(layer, "ana-second", false, "append")).toBeNull();
    const target = threadSaveTarget(layer, "ana-second", false, "forget");
    expect(target).toEqual({ botId: layer, threadId: "ana-second" });
    scopedMemoryUpdate(layer, { action: "forget", oldText: "Meadow" }, { source: "test", aboutMe: null }, target);
    expect(readThreadNotes(layer, "ana-second")).not.toContain("Meadow");
  });

  it("lifts a forget only in the memory its notes belong to, never in a common one they are kept apart from", () => {
    const common = "notes-common--room-g1", apart = "notes-apart--room-g2";
    for (const layer of [common, apart]) { ensureWorkspace(layer); rememberForgotten("Meadow", () => false, layer); }
    const save = (layer: string, home: string) => scopedMemoryUpdate(layer, { action: "append", text: "The Meadow clause", scope: "thread" }, { source: "test", aboutMe: null }, { botId: home, threadId: "ana-second" });
    expect(save(common, apart).ok).toBe(true);
    expect(isForgotten("The Meadow clause", common), "the common memory still holds the forget").toBe(true);
    expect(save(apart, apart).ok).toBe(true);
    expect(isForgotten("The Meadow clause", apart), "notes kept in the memory itself lift it, as before").toBe(false);
  });
});

describe("a channel's subject", () => {
  const subject = (threadId: string) => threadId.startsWith("subject-"), layer = (botId: string, threadId: string) => layerId(botId, subjectAudience(threadId));
  const home = createThreadNotesHome({ personOf: () => null, allowed: () => false, subject, layer });

  it("keeps its own notes, also in the turn a queued run began", () => {
    const scoped = createThreadScope({ tasks: () => [{ threadId: "subject-1", createdAt: 1 }], chosen: () => undefined, room: () => false, routineRun: () => true, personOf: () => null, subject });
    expect([scoped("b", "subject-1"), scoped("b", "subject-gone"), scoped("b", "nobodys")]).toEqual([true, false, false]);
    expect([home("b", "subject-1"), home("b", "nobodys")]).toEqual(["b--subject-subject-1", null]);
  });

  it("saves a note in its own folder, where no other subject reads it, and nothing in the bot's memory", () => {
    const own = home("notes-bot", "subject-1")!, other = home("notes-bot", "subject-2")!;
    for (const folder of ["notes-bot", own, other]) ensureWorkspace(folder);
    const before = loadMemory("notes-bot")?.text, body = { action: "append", text: "The order waits for a part" };
    expect(scopedMemoryUpdate(own, body, { source: "test", aboutMe: null }, threadSaveTarget(own, "subject-1", true, "append")).ok).toBe(true);
    expect(readThreadNotes(own, "subject-1")).toContain("waits for a part");
    expect(readThreadNotes(other, "subject-2")).toBe("");
    expect(loadMemory("notes-bot")?.text).toBe(before);
  });

  it("keeps one file of notes for every session of a line", () => {
    const line = (threadId: string) => (threadId === "subject-9" ? "line-b" : "line-a"), shared = createThreadNotesHome({ personOf: () => null, allowed: () => false, subject, layer: (botId, threadId) => layerId(botId, subjectAudience(line(threadId))) });
    const [first, second, other] = ["subject-3", "subject-4", "subject-9"].map((threadId) => shared("notes-line", threadId)!) as [string, string, string];
    for (const folder of new Set([first, other])) ensureWorkspace(folder);
    expect(second).toBe(first);
    expect(scopedMemoryUpdate(first, { action: "append", text: "The batch waits for a label" }, { source: "test", aboutMe: null }, threadSaveTarget(first, "subject-3", true, "append")).ok).toBe(true);
    expect(readThreadNotes(second, "subject-4")).toContain("waits for a label");
    expect(threadNotesPrompt(second, "subject-4", { scoped: true, managedWrites: true })).toContain("waits for a label");
    expect(readThreadNotes(other, "subject-9")).toBe("");
    expect(readdirSync(join(workspaceDir(first), "memory", "threads"))).toEqual(["line-a.md"]);
  });

  it("passes the server's own rule of who writes a memory with that note, and with nothing wider", () => {
    const own = home("notes-policy", "subject-1")!, policy = createMemoryWritePolicy({ personal: () => false, closed: subject, manages: () => true });
    ensureWorkspace(own);
    const refused = (body: Record<string, unknown>) => policy.toolRefusal("subject-1", { log: false, body, notes: readThreadNotes(own, "subject-1") });
    const note = { action: "append", text: "The order waits for a part" };
    expect(refused(note)).toBeNull();
    expect(scopedMemoryUpdate(own, note, { source: "test", aboutMe: null }, threadSaveTarget(own, "subject-1", true, "append")).ok).toBe(true);
    expect(refused({ action: "remove", oldText: "waits for a part" })).toBeNull();
    for (const wider of [{ ...note, scope: "bot" }, { action: "remove", oldText: "in the bot's memory" }, { action: "forget", oldText: "part" }]) expect(refused(wider)).toMatchObject({ ok: false });
    expect([policy.folder("notes-policy", "subject-1"), policy.serverWrites("subject-1")]).toEqual([false, false]);
  });

  it("is told in one short sentence what it may save, in place of the rules of a memory it can't write", () => {
    const own = home("notes-bot", "subject-1")!, rules = memoryRulesPrompt(own, { managedWrites: true });
    expect(rules).toContain("this conversation's own notes");
    expect(Buffer.byteLength(rules)).toBeLessThanOrEqual(400);
    expect(rules).not.toContain("MEMORY.md");
    for (const cannot of [{ managedWrites: true, noWrites: true }, { managedWrites: false }, { managedWrites: true, enabled: false }]) expect(memoryRulesPrompt(own, cannot)).toBe("");
    const notes = threadNotesPrompt(own, "subject-1", { scoped: true, managedWrites: true });
    expect(notes).toContain("waits for a part");
    expect(notes).not.toMatch(/everywhere|the person/);
  });
});
