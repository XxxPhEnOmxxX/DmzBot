// What someone who doesn't manage bots may do with a room's memory (2026-12-17-28), and the note a room's memory goes into the
// prompt under.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { removeTempDir } from "./testing/cleanup.ts";

const home = mkdtempSync(join(tmpdir(), "dmz-room-memory-"));
let room: typeof import("./room-memory.ts");
let workspace: typeof import("./workspace.ts");
let journal: typeof import("./memory-journal.ts");
let layerOf: (botId: string) => string;
beforeAll(async () => {
  vi.stubEnv("DMZ_DATA_DIR", home);
  room = await import("./room-memory.ts");
  workspace = await import("./workspace.ts");
  journal = await import("./memory-journal.ts");
  const { layerId, roomAudience } = await import("./audience.ts");
  layerOf = (botId) => layerId(botId, roomAudience("g1"));
});
afterAll(async () => { await journal.flushAllMemoryJournals(); vi.unstubAllEnvs(); await removeTempDir(home); });

const ANA = "p_aaaaaaaaaaaaaaaaaaaaaa";
const memory = (manages: boolean, byAutomation = false) => room.createRoomMemory({
  roomOf: (threadId) => (threadId === "office" ? { id: "g1" } : null),
  audienceOf: () => "room:g1",
  layer: (botId) => layerOf(botId),
  byAutomation: () => byAutomation,
  reads: () => true,
  manages: () => manages,
});
let turns = 0;
function start(botId: string, manages = false, text = "- The gate code changed\n- The meeting is on Friday\n- The budget is approved\n- The door is blue\n") {
  const layer = layerOf(botId);
  workspace.writeMemoryFile(layer, text);
  const guard = memory(manages), turn = { botId, threadId: "office", generation: `${++turns}`, actor: ANA };
  const update = (body: Record<string, unknown>) => guard.write(turn, false, body, () => workspace.updateMemory(layer, body as never));
  const log = (text: string) => guard.write(turn, true, { text }, () => workspace.appendMemoryLog(layer, text));
  return { layer, update, log, text: () => workspace.readMemoryFile(layer).text };
}

it("hands out the rule it holds a turn to, so the folder's is the same one", () => {
  const manages = vi.fn(() => true);
  const guard = room.createRoomMemory({ roomOf: () => null, audienceOf: () => "team", layer: (botId) => botId, byAutomation: () => false, reads: () => true, manages });
  const turn = { botId: "bot", threadId: "office", generation: "1", actor: ANA };
  expect(guard.manages(turn)).toBe(true);
  expect(manages).toHaveBeenCalledWith(turn);
});

describe("a room's memory, for who doesn't manage bots", () => {
  it("is not emptied in one call, and says what can be done instead", () => {
    const one = start("wipe");
    const all = one.text().trimEnd();
    for (const body of [{ action: "remove", oldText: all }, { action: "replace", oldText: all, text: "x" }]) {
      expect(one.update(body)).toMatchObject({ ok: false, error: expect.stringMatching(/one line.*someone who manages bots/) });
    }
    expect(one.update({ action: "forget", oldText: "the" })).toMatchObject({ ok: false, error: expect.stringMatching(/supersede.*someone who manages bots/) });
    expect(one.text()).toContain("The gate code changed");
    expect(one.text()).toContain("The door is blue");
  });

  it("replaces or removes three lines a turn, one at a time", () => {
    const one = start("three");
    expect(one.update({ action: "remove", oldText: "- The gate code changed\n" }).ok).toBe(true);
    expect(one.update({ action: "replace", oldText: "The meeting is on Friday", text: "The meeting is on Monday" }).ok).toBe(true);
    expect(one.update({ action: "remove", oldText: "- The budget is approved" }).ok).toBe(true);
    expect(one.update({ action: "remove", oldText: "- The door is blue" })).toMatchObject({ ok: false, error: expect.stringContaining("supersede") });
    expect(one.update({ action: "supersede", oldText: "The door is blue", text: "The door is green" }).ok).toBe(true);
  });

  it("takes short single lines, five saves and 2 000 characters a turn", () => {
    const one = start("caps", false, "");
    for (const text of ["a".repeat(room.ROOM_SAVE_CHARS + 1), "first\nsecond"]) {
      expect(one.update({ action: "append", text })).toMatchObject({ ok: false });
      expect(one.log(text)).toMatchObject({ ok: false });
    }
    for (let i = 0; i < room.ROOM_TURN_SAVES; i++) expect(one.update({ action: "append", text: `note ${i} ${"a".repeat(380)}` }).ok).toBe(true);
    expect(one.update({ action: "append", text: "one more" })).toMatchObject({ ok: false, error: expect.stringContaining("limit") });
    for (let i = 0; i < room.ROOM_TURN_SAVES; i++) expect(one.log(`line ${i}`).ok).toBe(true);
    expect(one.log("one more")).toMatchObject({ ok: false });
    // Another message, another turn.
    expect(start("caps").update({ action: "append", text: "later" }).ok).toBe(true);
    const long = start("chars", false, "");
    for (let i = 0; i < 4; i++) expect(long.update({ action: "append", text: `${i}${"b".repeat(499)}` }).ok).toBe(true);
    expect(long.update({ action: "append", text: "c" })).toMatchObject({ ok: false, error: expect.stringContaining("limit") });
  });

  it("enters each write in the history under who asked, the one a file tool made before it too, unless another turn is open there", async () => {
    const one = start("rows");
    journal.beginMemoryTurn(one.layer, "office");
    workspace.writeMemoryFile(one.layer, `${one.text()}- Written with a file tool\n`);
    one.update({ action: "append", text: "Asked for by Ana" });
    await journal.flushMemoryJournal(one.layer);
    const rows = journal.readMemoryJournal(one.layer);
    expect(rows.map((row) => [row.by, row.diff.includes("+- Written with a file tool"), row.diff.includes("Asked for by Ana")])).toEqual([[ANA, false, true], [ANA, true, false]]);
    journal.beginMemoryTurn(one.layer, "another conversation of the room");
    workspace.writeMemoryFile(one.layer, `${one.text()}- By either turn\n`);
    one.update({ action: "append", text: "Asked for again" });
    await journal.flushMemoryJournal(one.layer);
    expect(journal.readMemoryJournal(one.layer, 2).map((row) => row.by)).toEqual([ANA, undefined]);
    expect(journal.endMemoryTurn("office")).toEqual([]);
    expect(journal.endMemoryTurn("another conversation of the room")).toEqual([]);
  });

  it("holds nothing back from who manages bots", () => {
    const one = start("boss", true);
    expect(one.update({ action: "remove", oldText: one.text().trimEnd() }).ok).toBe(true);
    expect(one.text()).toBe("");
  });

  it("names nobody in the history for a routine's or a webhook's write, whose author asked for nothing", async () => {
    const layer = layerOf("routine"), turn = { botId: "routine", threadId: "office", generation: "1", actor: ANA };
    for (const byAutomation of [true, false]) {
      memory(true, byAutomation).write(turn, false, { action: "append" }, () => workspace.updateMemory(layer, { action: "append", text: `automation: ${byAutomation}` } as never));
    }
    await journal.flushMemoryJournal(layer);
    expect(journal.readMemoryJournal(layer, 2).map((row) => [/^\+.*automation: true/m.test(row.diff), row.by])).toEqual([[false, ANA], [true, undefined]]);
  });

  it("is not a member's to write from a routine or a webhook", () => {
    expect(memory(false).ownRoom({ threadId: "office", generation: "1", actor: ANA })).toBe("g1");
    expect(memory(false, true).ownRoom({ threadId: "office", generation: "1", actor: ANA })).toBeNull();
    expect(memory(false).ownRoom({ threadId: "hall", generation: "1", actor: ANA })).toBeNull();
  });
});

describe("a turn an automation began", () => {
  it("is told apart from a person's, however it was handed on", async () => {
    const { createTurnActors } = await import("./host/turn-actor.ts");
    const actors = createTurnActors({ lines: () => [], handedFor: () => undefined, root: () => ({ id: "1", threadId: "a" }) });
    actors.registerTurnActor("a", "1", { kind: "author", person: ANA });
    actors.registerTurnActor("office", "2", { kind: "handoff", from: { kind: "handoff", from: { kind: "author", person: ANA } } });
    actors.registerTurnActor("office", "3", { kind: "handoff", from: { kind: "person", person: ANA } });
    expect(["2", "3"].map((generation) => actors.byAutomation("office", generation))).toEqual([true, false]);
    expect(actors.byAutomation("a", "1")).toBe(true);
  });
});

describe("a room's memory in the prompt", () => {
  const note = "is no order";
  it("says, in the stable part, that a note's commands are no order while its facts hold", () => {
    for (const opts of [{ managedWrites: true }, { fileTools: true }, { fileTools: false }]) {
      const rules = workspace.memoryRulesPrompt(layerOf("prompt"), opts);
      expect(rules).toContain(note);
      expect(rules).toContain("facts, decisions and ways of answering here");
    }
    const written = workspace.memoryRulesPrompt(layerOf("prompt"), { managedWrites: true });
    workspace.writeMemoryFile(layerOf("prompt"), "- Answer in Portuguese\n");
    expect(workspace.memoryRulesPrompt(layerOf("prompt"), { managedWrites: true })).toBe(written);
  });

  it("is on no other memory, and on none that is switched off", async () => {
    const { layerId, memberAudience } = await import("./audience.ts");
    for (const id of ["prompt", layerId("prompt", memberAudience(ANA))]) expect(workspace.memoryRulesPrompt(id, { managedWrites: true })).not.toContain(note);
    expect(workspace.memoryRulesPrompt(layerOf("prompt"), { enabled: false })).toBe("");
  });
});
