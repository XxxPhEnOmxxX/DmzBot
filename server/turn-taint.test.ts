import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { createTurnTaint, sourceOfToolStart } from "./turn-taint.ts";

describe("turn taint", () => {
  let dir: string;
  let file: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "turn-taint-"));
    file = join(dir, "turn-taint.json");
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  const open = () => createTurnTaint({ file });

  it("marks a conversation once per source and leaves the others alone", () => {
    const taint = open();
    expect(taint.turnReadOutside("t1")).toBe(false);
    taint.markRead("t1", { kind: "email" });
    taint.markRead("t1", { kind: "connector", name: "Gmail" });
    taint.markRead("t1", { kind: "email" });
    expect(taint.readSources("t1")).toEqual([{ kind: "email" }, { kind: "connector", name: "Gmail" }]);
    expect(taint.turnReadOutside("t1")).toBe(true);
    expect(taint.turnReadOutside("t2")).toBe(false);
  });

  it("tells of each read, not only the first of a source, and a listener that fails changes no mark", () => {
    const seen: string[] = [];
    const taint = createTurnTaint({ file, onRead: (threadId, source) => { seen.push(`${threadId}:${source.kind}`); throw new Error("no"); } });
    taint.markRead("t1", { kind: "email" });
    taint.markRead("t1", { kind: "email" });
    taint.observe({ type: "item.started", threadId: "t1", itemType: "tool", title: "WebFetch" });
    taint.turnStarted("t1", { kind: "outside", event: true });
    expect(seen).toEqual(["t1:email", "t1:email", "t1:web-search", "t1:event"]);
    expect(taint.readSources("t1").map((source) => source.kind)).toEqual(["email", "web-search", "event"]);
  });

  it("survives a restart", () => {
    open().markRead("t1", { kind: "browser", name: "example.com" });
    expect(open().readSources("t1")).toEqual([{ kind: "browser", name: "example.com" }]);
  });

  it("writes the file only when a conversation gains a source", () => {
    const taint = open();
    taint.markRead("t1", { kind: "email" });
    rmSync(file);
    taint.markRead("t1", { kind: "email" });
    taint.inherit("none", "t1");
    taint.freshStart("never-marked");
    expect(existsSync(file)).toBe(false);
    taint.markRead("t1", { kind: "data" });
    expect(existsSync(file)).toBe(true);
  });

  it("keeps a short name only", () => {
    const taint = open();
    taint.markRead("t1", { kind: "mcp", name: `  ${"a".repeat(200)}\nrest  ` });
    expect(taint.readSources("t1")[0]!.name).toHaveLength(64);
    expect(taint.readSources("t1")[0]!.name).not.toContain("\n");
  });

  it("follows a hand-off and stays with the sender", () => {
    const taint = open();
    taint.markRead("from", { kind: "email" });
    taint.inherit("from", "to");
    taint.markRead("to", { kind: "web-search" });
    taint.inherit("to", "from");
    expect(taint.readSources("from")).toEqual([{ kind: "email" }, { kind: "web-search" }]);
  });

  it("says whether one conversation holds all that another read", () => {
    const taint = open();
    expect([taint.covers("t1", "t2"), taint.covers("t1", "t1")]).toEqual([true, true]);
    taint.markRead("t2", { kind: "connector", name: "Gmail" });
    taint.markRead("t1", { kind: "connector", name: "Slack" });
    expect([taint.covers("t1", "t2"), taint.covers("t2", "t2")]).toEqual([false, true]);
    taint.inherit("t2", "t1");
    expect([taint.covers("t1", "t2"), taint.covers("t2", "t1")]).toEqual([true, false]);
  });

  it("tells that another line of work was read, also by what is handed over, and however much was read before", () => {
    const told: string[] = [], taint = createTurnTaint({ file, onAcross: (threadId) => { told.push(threadId); } });
    for (let i = 0; i < 40; i++) taint.markRead("t1", { kind: "mcp", name: `s${i}` });
    expect([taint.readAcross("t1"), told]).toEqual([false, []]);
    taint.markRead("t1", { kind: "line" });
    taint.inherit("t1", "t2");
    taint.inherit("t1", "t2");
    taint.inherit("t3", "t4");
    expect([taint.readAcross("t1"), taint.readAcross("t2"), taint.readAcross("t4")]).toEqual([true, true, false]);
    expect(told).toEqual(["t1", "t2", "t2"]);
    expect(createTurnTaint({ file }).readAcross("t2"), "after a restart").toBe(true);
    taint.freshStart("t2");
    expect(taint.readAcross("t2")).toBe(false);
    writeFileSync(file, "{");
    expect(createTurnTaint({ file }).readAcross("t9"), "what cannot be told counts").toBe(true);
  });

  it("is cleared by a fresh start and by deleting the conversation", () => {
    const taint = open();
    taint.markRead("t1", { kind: "email" });
    taint.markRead("t2", { kind: "email" });
    taint.freshStart("t1");
    taint.forget("t2");
    expect(open().turnReadOutside("t1")).toBe(false);
    expect(open().turnReadOutside("t2")).toBe(false);
  });

  it("counts every conversation as marked when the file cannot be read, until each starts fresh", () => {
    writeFileSync(file, "{ not json");
    const taint = open();
    expect(taint.readSources("t1")).toEqual([{ kind: "unknown" }]);
    taint.freshStart("t1");
    expect(taint.turnReadOutside("t1")).toBe(false);
    const again = open();
    expect(again.turnReadOutside("t1")).toBe(false);
    expect(again.turnReadOutside("t2")).toBe(true);
    again.markRead("t1", { kind: "email" });
    expect(again.readSources("t1")).toEqual([{ kind: "email" }]);
  });

  it("marks a turn an outside event started", () => {
    const taint = open();
    taint.turnStarted("t1", { kind: "outside", event: true });
    taint.turnStarted("t2", { kind: "outside" });
    taint.turnStarted("t3", { kind: "user", request: "hi" });
    expect(taint.readSources("t1")).toEqual([{ kind: "event" }]);
    expect(taint.turnReadOutside("t2")).toBe(false);
    expect(taint.turnReadOutside("t3")).toBe(false);
  });

  it("follows what the conversation store records", () => {
    const taint = open();
    const message = (threadId: string, extra: object) => taint.storeChanged({ type: "message", threadId, message: { role: "user", kind: "text", ...extra } });
    message("files", { attachments: [{ kind: "file" }] });
    message("voice", { attachments: [{ kind: "audio" }] });
    message("plain", {});
    message("typed", { text: 'Keep this\n<attached-file path="/x/notes.txt" name="notes.txt" />' });
    message("picture", { text: '<attached-image path="/x/dot.png" name="dot.png" />' });
    message("sent", { role: "bot", attachments: [{ kind: "file" }] });
    message("posted", { role: "bot", kind: "activity", threadPost: { fromThreadId: "files" } });
    expect(taint.readSources("files")).toEqual([{ kind: "attachment" }]);
    expect(taint.readSources("posted")).toEqual([{ kind: "attachment" }]);
    expect(taint.readSources("typed")).toEqual([{ kind: "attachment" }]);
    expect(taint.readSources("picture")).toEqual([{ kind: "attachment" }]);
    for (const untouched of ["voice", "plain", "sent"]) expect(taint.turnReadOutside(untouched)).toBe(false);

    message("files", { role: "bot", kind: "compaction", compaction: { fresh: false } });
    expect(taint.turnReadOutside("files")).toBe(true);
    message("files", { role: "bot", kind: "compaction", compaction: { fresh: true } });
    expect(taint.turnReadOutside("files")).toBe(false);
    taint.storeChanged({ type: "thread.deleted", threadId: "posted" });
    expect(taint.turnReadOutside("posted")).toBe(false);
  });

  it("leaves a server behind the door to the door: the start of a call marks nothing, its end does (2026-12-13-13, F4c2)", () => {
    const taint = open();
    taint.mcpMounted("t1", ["crm"], true, true);
    taint.observe({ type: "item.started", threadId: "t1", itemType: "tool", itemId: "a", title: "mcp__crm__send" });
    expect(taint.readSources("t1")).toEqual([]);
    taint.observe({ type: "item.completed", threadId: "t1", itemType: "tool", itemId: "a" });
    expect(taint.readSources("t1")).toEqual([{ kind: "mcp", name: "crm" }]);
  });

  it("marks a guarded call whose end never came when the turn ends, and marks other servers at the start", () => {
    const taint = open();
    taint.mcpMounted("t1", ["crm"], true, true);
    taint.observe({ type: "item.started", threadId: "t1", itemType: "tool", itemId: "a", title: "mcp__crm__send" });
    taint.observe({ type: "item.started", threadId: "t1", itemType: "tool", itemId: "b", title: "mcp__other__list" });
    expect(taint.readSources("t1")).toEqual([{ kind: "mcp", name: "other" }]);
    taint.observe({ type: "turn.completed", threadId: "t1" });
    expect(taint.readSources("t1")).toEqual([{ kind: "mcp", name: "other" }, { kind: "mcp", name: "crm" }]);
  });

  it("marks at the start again once the conversation's turn has no door", () => {
    const taint = open();
    taint.mcpMounted("t1", ["crm"], true, true);
    taint.mcpMounted("t1", ["crm"], true, false);
    taint.observe({ type: "item.started", threadId: "t1", itemType: "tool", itemId: "a", title: "mcp__crm__send" });
    expect(taint.readSources("t1")).toEqual([{ kind: "mcp", name: "crm" }]);
  });
});

describe("source of a tool the engine ran", () => {
  const start = (event: { title?: string; mcpServer?: string }) => sourceOfToolStart({ itemType: "tool", ...event });

  it("names the person's own MCP server, by the title or by what the engine informs", () => {
    expect(start({ title: "mcp__crm__list_clients" })).toEqual({ kind: "mcp", name: "crm" });
    expect(start({ title: "list_clients", mcpServer: "crm" })).toEqual({ kind: "mcp", name: "crm" });
  });

  it("leaves DmzBot's own servers to the places that run them", () => {
    for (const server of ["agents", "composio", "browser", "email", "data", "computer", "ogb"]) {
      expect(start({ title: `mcp__${server}__x` })).toBeNull();
      expect(start({ title: "x", mcpServer: server })).toBeNull();
    }
  });

  it("names the engine's own web search and fetch", () => {
    for (const title of ["WebSearch", "WebFetch", "web_search"]) expect(start({ title })).toEqual({ kind: "web-search" });
  });

  it("ignores everything else", () => {
    expect(start({ title: "Read" })).toBeNull();
    expect(start({ title: "ls -la" })).toBeNull();
    expect(sourceOfToolStart({ itemType: "reasoning" })).toBeNull();
  });
});

describe("mcpMounted", () => {
  it("marks a turn that mounts a server of the person's on an engine that doesn't say which one ran, and only there", () => {
    const dir = mkdtempSync(join(tmpdir(), "turn-taint-mounted-"));
    try {
      const taint = createTurnTaint({ file: join(dir, "turn-taint.json") });
      taint.mcpMounted("named", ["crm"], true);
      taint.mcpMounted("none", [], false);
      expect([taint.turnReadOutside("named"), taint.turnReadOutside("none")]).toEqual([false, false]);
      taint.mcpMounted("unnamed", ["crm", "erp"], undefined);
      expect(taint.readSources("unnamed")).toEqual([{ kind: "mcp", name: "crm" }, { kind: "mcp", name: "erp" }]);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

});

describe("the card that says the conversation read outside content", () => {
  const dir = mkdtempSync(join(tmpdir(), "turn-taint-card-"));
  afterEach(() => rmSync(join(dir, "turn-taint.json"), { force: true }));
  const card = (extra: Record<string, unknown>): { id: string; kind: string; card?: object } => ({ id: "m1", kind: "options", card: { requestId: "r1", title: "Send?", ...extra } });

  it("names each kind once on a send or a change waiting for a yes, and nothing elsewhere", () => {
    const taint = createTurnTaint({ file: join(dir, "turn-taint.json") });
    expect(taint.noteCard("t1", card({ outboundRequest: {} }))).toEqual(card({ outboundRequest: {} }));
    taint.markRead("t1", { kind: "email" });
    taint.markRead("t1", { kind: "mcp", name: "a" });
    taint.markRead("t1", { kind: "mcp", name: "b" });
    for (const field of ["outboundRequest", "heldAction", "routineRequest", "skillBatch"])
      expect(taint.noteCard("t1", card({ [field]: {} })).card).toMatchObject({ outsideSources: ["email", "mcp"] });
    for (const plain of [card({}), card({ routineRequest: {}, requestType: "question" }), { id: "m2", kind: "text" } as ReturnType<typeof card>])
      expect(taint.noteCard("t1", plain)).toEqual(plain);
  });
});
