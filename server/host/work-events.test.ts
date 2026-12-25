import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { createAutomationLog } from "./automation-log.ts";
import { addressOf, createWorkEvents, openedAddress } from "./work-events.ts";

const dirs: string[] = [];
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });

const RUN = { subject: { kind: "routine" as const, id: "r-1" }, responsible: "ana@example.com", runId: "run-1" };
function fixture(over: { run?: object | null; broken?: boolean; generation?: string | undefined } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "work-events-"));
  dirs.push(dir);
  const log = createAutomationLog({ file: join(dir, "log.json") });
  const events = createWorkEvents({
    unattended: () => ("run" in over ? over.run as never : RUN),
    generationOf: () => ("generation" in over ? over.generation : "gen-1"),
    botOf: () => "bot-1",
    log: () => (over.broken ? { ...log, record: () => { throw new Error("disk full"); } } : log),
    now: () => 1_000,
  });
  return { events, log };
}
const TURN = { botId: "bot-1", threadId: "t-1", generation: "gen-1" };

describe("what unattended work leaves on the Automations screen (2026-12-13-13)", () => {
  it("keeps the three events with the run behind them, and counts a repeat", () => {
    const { events, log } = fixture();
    events.read("t-1", { kind: "connector", name: "Gmail" });
    events.read("t-1", { kind: "connector", name: "Gmail" });
    events.egress(TURN, "https://api.example.com/v1/people?token=abc", "agent_browser_open");
    events.refused(TURN, "propose_bot_deletion", "delete", "needs-person");
    expect(log.events()).toEqual([
      { at: 1_000, type: "outside-content-read", ...RUN, threadId: "t-1", source: "connector:Gmail", needsAttention: false, count: 2 },
      { at: 1_000, type: "data-egress", ...RUN, threadId: "t-1", source: "api.example.com:443", tool: "agent_browser_open", needsAttention: false, count: 1 },
      { at: 1_000, type: "gate-refused", ...RUN, threadId: "t-1", cls: "delete", tool: "propose_bot_deletion", reason: "needs-person", needsAttention: true, count: 1 },
    ]);
  });

  it("records nothing for a turn a person asked for, or one with no run", () => {
    for (const run of [null, { subject: RUN.subject }, {}]) {
      const { events, log } = fixture({ run });
      events.read("t-1", { kind: "email" });
      events.egress(TURN, "https://example.com/", "agent_browser_open");
      events.refused(TURN, "propose_bot_deletion", "delete", "needs-person");
      expect(log.events()).toEqual([]);
    }
    const { events, log } = fixture({ generation: undefined });
    events.read("t-1", { kind: "email" });
    expect(log.events()).toEqual([]);
  });

  it("never throws when the log or the run cannot be read", () => {
    const { events } = fixture({ broken: true });
    expect(() => { events.read("t-1", { kind: "email" }); events.egress(TURN, "https://example.com/", "x"); events.refused(TURN, "x", undefined, "unchecked"); }).not.toThrow();
    const thrown = createWorkEvents({ unattended: () => { throw new Error("no"); }, generationOf: () => "g", botOf: () => "b", log: () => { throw new Error("no"); } });
    expect(() => thrown.read("t-1", { kind: "email" })).not.toThrow();
  });

  it("names a source only by a server's or app's own short name, never by words from what was read", () => {
    const { events, log } = fixture();
    events.read("t-1", { kind: "mcp", name: "notes-server" });
    events.read("t-1", { kind: "mcp", name: "https://bob:hunter2@evil.example/x?key=1" });
    events.read("t-1", { kind: "mcp", name: "a".repeat(200) });
    events.read("t-1", { kind: "browser", name: "Invoice for Ana — page title" });
    events.read("t-1", { kind: "email", name: "Re: your password" });
    expect(log.events().map((line) => line.source)).toEqual(["mcp:notes-server", "mcp", "browser", "email"]);
    expect(JSON.stringify(log.events())).not.toMatch(/hunter2|evil|password|Invoice/);
  });

  it("keeps only host and port of an address", () => {
    expect(addressOf("https://bob:hunter2@Example.com:8443/a/b?token=1#x")).toBe("example.com:8443");
    expect(addressOf("http://example.com/a.csv")).toBe("example.com:80");
    expect(addressOf("postgres://bob:hunter2@db.example.com/shop?sslmode=require")).toBe("db.example.com:5432");
    expect(addressOf("mysql://bob:hunter2@10.0.0.5:3307/shop")).toBe("10.0.0.5:3307");
    // A password a looser reader would take for the host: nothing of the address is kept.
    expect(addressOf("postgres://bob:p#ss@w0rd@db.example.com/shop")).toBe("postgres");
    expect(addressOf("s3://bucket-name/secret/path.parquet")).toBe("s3");
    for (const local of ["~/data/a.csv", "/tmp/a.csv", "a.csv", "about:blank", "data:text/plain,hi", "file:///etc/passwd"]) expect(addressOf(local)).toBeNull();
    expect(addressOf("example.com/search?q=secret", { bare: true })).toBe("example.com:443");
    expect(addressOf("example.com/a.csv")).toBeNull();
  });

  it("reads the address a browser call opens", () => {
    expect(openedAddress({ name: "agent_browser_open", arguments: { url: "https://example.com/a" } })).toEqual({ tool: "agent_browser_open", url: "https://example.com/a" });
    expect(openedAddress({ name: "agent_browser_navigate", arguments: { url: "example.com" } })).toEqual({ tool: "agent_browser_navigate", url: "example.com" });
    expect(openedAddress({ name: "agent_browser_tabs", arguments: { action: "new", url: "https://example.com" } })).toEqual({ tool: "agent_browser_tabs", url: "https://example.com" });
    for (const params of [{ name: "agent_browser_navigate", arguments: { action: "back" } }, { name: "agent_browser_read", arguments: {} }, { name: "agent_browser_click", arguments: { url: "https://x.example" } }, null]) {
      expect(openedAddress(params)).toBeNull();
    }
  });

  it("holds a run to 32 lines of reads and addresses, so they never push a refusal out", () => {
    const { events, log } = fixture();
    events.refused(TURN, "propose_bot_deletion", "delete", "needs-person");
    for (let i = 0; i < 40; i++) events.egress(TURN, `https://h${i}.example/`, "agent_browser_open");
    for (let i = 0; i < 40; i++) events.read("t-1", { kind: "mcp", name: `server-${i}` });
    events.egress(TURN, "https://h0.example/", "agent_browser_open");
    const lines = log.events();
    expect(lines.filter((line) => line.type !== "gate-refused" && line.source !== "other")).toHaveLength(32);
    expect(lines.filter((line) => line.source === "other").map((line) => [line.type, line.count])).toEqual([["data-egress", 8], ["outside-content-read", 40]]);
    expect(lines.find((line) => line.type === "gate-refused")).toMatchObject({ reason: "needs-person", count: 1 });
    expect(lines.find((line) => line.source === "h0.example:443")).toMatchObject({ count: 2 });
  });
});
