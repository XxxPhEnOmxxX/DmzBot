// Server mode: a person's conversations with a bot keep their own notes, and each person's main one is theirs alone
// (2026-12-17-02).
import { describe, expect, it } from "vitest";

import { isForgotten, rememberForgotten } from "./profile-learned.ts";
import { createThreadNotesHome, createThreadScope, readThreadNotes, scopedMemoryUpdate, threadSaveTarget, updateThreadNotes } from "./thread-notes.ts";
import { ensureWorkspace } from "./workspace.ts";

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
