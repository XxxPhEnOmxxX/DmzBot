// Who may write a conversation's memory, turn by turn (2026-12-22-01): by file, by tool and by the server itself.
import { describe, expect, it } from "vitest";

import { createMemoryWritePolicy, memoryFolderNotice } from "./memory-write-policy.ts";
import { buildSystemPrompt } from "./system-prompt.ts";

const ADMIN = "p_admin", ANA = "p_ana";
const fail = () => { throw new Error("no answer"); };

/** A room "office", Ana's private "mine", a channel's "subject" and a conversation of nobody's, "none". */
function policy(more: Partial<Parameters<typeof createMemoryWritePolicy>[0]> = {}) {
  return createMemoryWritePolicy({
    personal: (threadId) => threadId === "mine",
    closed: (threadId) => threadId === "subject",
    manages: (turn) => turn.actor === ADMIN,
    ...more,
  });
}
const turn = (threadId: string, actor?: string, botId = "bot-a") => ({ botId, threadId, generation: "g", ...(actor ? { actor } : {}) });

describe("the memory folder in a turn's box", () => {
  it("in a room is written only for who manages bots, and each turn is decided anew", () => {
    const one = policy();
    for (const [actor, write] of [[ANA, false], [ADMIN, true], [ANA, false], [undefined, false]] as const) {
      expect(one.begin(turn("office", actor))).toBe(write);
      expect(one.folder("bot-a", "office")).toBe(write);
    }
  });

  it("asks who manages with the whole turn, so an automation counts by its author", () => {
    const asked: unknown[] = [];
    const one = policy({ manages: (input) => { asked.push(input); return true; } });
    expect(one.begin(turn("office"))).toBe(true);
    expect(asked).toEqual([turn("office")]);
  });

  it("holds the turn's answer until the next turn begins, for that bot and that conversation only", () => {
    let manages = true;
    const one = policy({ manages: () => manages });
    one.begin(turn("office", ADMIN));
    manages = false;
    expect(one.folder("bot-a", "office")).toBe(true);
    expect(one.folder("bot-b", "office")).toBe(false);
    expect(one.folder("bot-a", "other-room")).toBe(false);
  });

  it("before any turn is written in a person's own conversation and read-only everywhere else", () => {
    const one = policy();
    expect(["mine", "office", "subject", "none"].map((threadId) => one.folder("bot-a", threadId))).toEqual([true, false, false, false]);
    expect(one.begin(turn("mine", ANA))).toBe(true);
    expect(one.begin(turn("none"))).toBe(false);
  });

  it("treats a conversation that is no room's, no one person's and not closed as a room: only who manages bots writes it", () => {
    const one = policy();
    expect(one.folder("bot-a", "none"), "in doubt").toBe(false);
    expect([ANA, undefined, ADMIN].map((actor) => one.begin(turn("none", actor)))).toEqual([false, false, true]);
    expect(one.folder("bot-a", "none")).toBe(true);
  });

  it("is read-only in a closed conversation, whoever asks, even one that closed after a turn began", () => {
    let closed = false;
    const one = policy({ closed: () => closed });
    expect(one.begin(turn("office", ADMIN))).toBe(true);
    closed = true;
    expect(one.folder("bot-a", "office")).toBe(false);
    expect(one.begin(turn("office", ADMIN))).toBe(false);
    expect(one.folder("bot-a", "mine")).toBe(false);
  });

  it("is read-only when any question has no answer, and the turn goes on", () => {
    for (const broken of [{ manages: fail }, { personal: fail }, { closed: fail }]) {
      const one = policy(broken);
      expect(one.begin(turn("office", ADMIN)), Object.keys(broken)[0]).toBe(false);
      expect(one.folder("bot-a", "office")).toBe(false);
    }
    expect(policy({ personal: fail }).folder("bot-a", "mine")).toBe(false);
  });

  it("keeps a bounded number of answers, the oldest let go to read-only", () => {
    const one = policy({ manages: () => true });
    one.begin(turn("first"));
    one.begin(turn("kept"));
    for (let i = 0; i < 998; i++) one.begin(turn(`room-${i}`));
    one.begin(turn("kept"));
    one.begin(turn("last"));
    expect(["first", "kept", "last"].map((threadId) => one.folder("bot-a", threadId))).toEqual([false, true, true]);
  });
});

describe("the memory tools in a closed conversation", () => {
  const refused = { ok: false, code: "invalid", error: expect.stringMatching(/^Not saved\. /) };
  const notes = "- The invoice is due on Friday";

  it("leaves every other conversation as it was", () => {
    for (const threadId of ["mine", "office", "none"]) {
      for (const body of [{ action: "append", text: "x" }, { action: "prefer", text: "x" }, { action: "forget", oldText: "x" }]) expect(policy().toolRefusal(threadId, { log: false, body, notes: null })).toBeNull();
      expect(policy().toolRefusal(threadId, { log: true, body: { text: "x" }, notes: null })).toBeNull();
    }
  });

  it("lets through only the conversation's own notes", () => {
    const ask = (body: Record<string, unknown>) => policy().toolRefusal("subject", { log: false, body, notes });
    for (const body of [
      { action: "append", text: "Paid" }, { action: "append", text: "Paid", scope: "thread" },
      { action: "replace", oldText: "Friday", text: "Monday" }, { action: "supersede", oldText: "due on Friday", text: "paid" }, { action: "remove", oldText: notes },
      // Said to be this conversation's: a passage that is not there is a conflict there, never a change elsewhere.
      { action: "replace", oldText: "Tuesday", text: "Monday", scope: "thread" },
    ]) expect(ask(body), JSON.stringify(body)).toBeNull();
    for (const body of [
      { action: "append", text: "Paid", scope: "everywhere" }, { action: "append", text: "Paid", scope: "all" }, { action: "append", text: "Paid", scope: null },
      { action: "prefer", text: "Short replies" }, { action: "forget", oldText: "invoice" }, { action: "forget", oldText: "invoice", scope: "thread" },
      { action: "import", text: "x" }, {},
      // With no scope, a passage outside the notes would be changed in MEMORY.md.
      { action: "replace", oldText: "Tuesday", text: "Monday" }, { action: "remove", oldText: "Tuesday" }, { action: "supersede", oldText: "Tuesday", text: "x" },
    ]) expect(ask(body), JSON.stringify(body)).toEqual(refused);
    expect(policy().toolRefusal("subject", { log: false, body: undefined, notes })).toEqual(refused);
  });

  it("refuses its own notes too while they have no place of their own, and the daily log always", () => {
    expect(policy().toolRefusal("subject", { log: false, body: { action: "append", text: "Paid" }, notes: null })).toEqual(refused);
    expect(policy().toolRefusal("subject", { log: false, body: { action: "append", text: "Paid", scope: "thread" }, notes: null })).toEqual(refused);
    expect(policy().toolRefusal("subject", { log: false, body: { action: "append", text: "Paid" }, notes: "" }), "a place with no notes yet").toBeNull();
    expect(policy().toolRefusal("subject", { log: true, body: { text: "Paid" }, notes })).toEqual(refused);
  });

  it("counts a conversation nobody can answer for as closed", () => {
    expect(policy({ closed: fail }).toolRefusal("office", { log: false, body: { action: "append", text: "x" }, notes: null })).toEqual(refused);
    expect(policy({ closed: fail }).serverWrites("office")).toBe(false);
  });
});

it("the server's own capture and daily line are kept out of a closed conversation only", () => {
  expect(["mine", "office", "none", "subject"].map((threadId) => policy().serverWrites(threadId))).toEqual([true, true, true, false]);
});

describe("what a turn is told of a read-only folder", () => {
  const told = { writable: false, boxOn: true, fileTools: true };

  it("is one sentence of at most 200 bytes, only where it is true and of use", () => {
    const text = memoryFolderNotice(told);
    expect(text).toMatch(/^ The files in this conversation's memory are read-only in this turn, topic notes included\./);
    expect(Buffer.byteLength(text, "utf8")).toBeLessThanOrEqual(200);
    for (const other of [{ writable: true }, { boxOn: false }, { fileTools: false }, { enabled: false }, { noWrites: true }]) expect(memoryFolderNotice({ ...told, ...other }), JSON.stringify(other)).toBe("");
  });

  it("adds nothing to an ordinary private turn, whoever's it is", () => {
    const one = policy();
    for (const actor of [ANA, ADMIN]) {
      one.begin(turn("mine", actor));
      expect(memoryFolderNotice({ ...told, writable: one.folder("bot-a", "mine") })).toBe("");
    }
  });

  it("leaves the fixed part of the prompt as it is", () => {
    const prompt = (notice: string) => buildSystemPrompt("You are Kiwi.", "", [
      { id: "memory-rules", label: "How memory works", text: " Keep notes." }, { id: "memory", label: "Memory", text: `\n\nYour memory (MEMORY.md):\n- figs${notice}` },
    ], { env: {} });
    const plain = prompt(""), noticed = prompt(memoryFolderNotice(told));
    expect(noticed.stable).toBe(plain.stable);
    expect(noticed.volatile).toContain("read-only in this turn");
    expect(plain.volatile).not.toContain("read-only in this turn");
  });
});

describe("a turn that read another line of work", () => {
  it("writes no memory by tool, by file or by the server, until the next turn begins", () => {
    const one = policy(), save = { log: false, body: { action: "append", text: "x" }, notes: null };
    one.begin(turn("mine", ANA));
    expect([one.folder("bot-a", "mine"), one.serverWrites("mine"), one.toolRefusal("mine", save)]).toEqual([true, true, null]);
    one.readAcross("mine");
    expect([one.folder("bot-a", "mine"), one.serverWrites("mine"), one.serverWrites("office")]).toEqual([false, false, true]);
    expect(one.toolRefusal("mine", save)?.error).toMatch(/another line/);
    expect(one.toolRefusal("mine", { ...save, log: true })?.error).toMatch(/another line/);
    expect(one.toolRefusal("mine", { log: false, body: { action: "append", text: "x", scope: "thread" }, notes: "" })?.error, "its own notes too").toMatch(/another line/);
    one.begin(turn("mine", ANA));
    expect([one.folder("bot-a", "mine"), one.serverWrites("mine"), one.toolRefusal("mine", save)]).toEqual([true, true, null]);
  });
});
