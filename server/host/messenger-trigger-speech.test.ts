// The work of a trigger speaks in its group only while its line saw nothing the group may not (2026-12-27-99, P9).
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import type { GroupTool } from "../identity/messenger-groups.ts";
import { openMessengers, type MessengerDb } from "../messengers/db.ts";
import { removeTempDir } from "../testing/cleanup.ts";
import { createLineReach, createTriggerSpeech, engineHasOwnTools, type LineReachDeps, type TriggerSpeechDeps } from "./messenger-trigger-speech.ts";

const closes: (() => unknown)[] = [];
afterEach(async () => { for (const close of closes.splice(0).toReversed()) await close(); });

const TURN = { botId: "desk", threadId: "t1", generation: "g1" };
const MARK: GroupTool = { bot: "desk", connection: "crm", mark: "read-act", reads: ["find"] };
const call = (server: string, tool: string) => ({ server, tool, arguments: {} });

function fixture(over: Partial<LineReachDeps> & Partial<TriggerSpeechDeps> = {}) {
  const dir = mkdtempSync(join(tmpdir(), "dmz-trigger-speech-"));
  closes.push(() => removeTempDir(dir));
  let store: MessengerDb, reach: ReturnType<typeof createLineReach>, speech: ReturnType<typeof createTriggerSpeech>;
  const said: [string, string, string][] = [];
  let line = "line-1", group: string | null = "conversation-1";
  const open = () => {
    store?.close();
    store = openMessengers(dir);
    const deps: LineReachDeps & Omit<TriggerSpeechDeps, "reach"> = {
      store, lineOf: () => ({ line, group }), marks: () => [MARK], connects: () => true, classOf: () => null, ownTools: () => false, commands: () => false,
      mandated: () => true, speak: (to, bot, text) => { said.push([to, bot, text]); return { ok: true, id: "1" }; }, ...over,
    };
    reach = createLineReach(deps);
    speech = createTriggerSpeech({ ...deps, reach });
  };
  open();
  closes.push(() => store.close());
  return {
    reopen: open, said,
    on: (next: string, to: string | null = "conversation-1") => { line = next; group = to; },
    before: (method: string, path: string, body?: unknown) => reach.before(TURN, method, `/api/internal/${path}`, async () => body),
    say: (text = "On it.") => speech.say(TURN, text),
    begin: () => reach.begin(TURN),
    saw: () => store.db.prepare("SELECT saw FROM trigger_lines WHERE line = ?").get(line)?.saw ?? null,
    breaks: () => store.db.exec("CREATE TRIGGER refuse BEFORE INSERT ON trigger_lines BEGIN SELECT RAISE(ABORT, 'full'); END"),
    drops: () => store.db.exec("DROP TABLE trigger_lines"),
  };
}

describe("what a trigger's line saw", () => {
  it("speaks once when nothing is wrong, by the group of the line", () => {
    const { say, said } = fixture();
    expect(say()).toEqual({ ok: true });
    expect(said).toEqual([["conversation-1", "desk", "On it."]]);
  });

  it("is marked by a closed route before the call goes, and stays so through other work and a restart", async () => {
    const { before, say, saw, reopen, said } = fixture();
    expect(await before("POST", "coordinate-bots", {})).toBe(true);
    expect(saw()).toBe("route");
    reopen();
    expect(say()).toEqual({ ok: false, why: "saw-more" });
    expect(said).toEqual([]);
  });

  it("is not marked by what carries the turn, nor by the call that speaks, nor by listing tools, nor by a listed read", async () => {
    const { before, saw } = fixture();
    await before("POST", "hook", {});
    await before("GET", "skills");
    await before("POST", "messenger", { action: "speak", text: "Hi" });
    await before("POST", "connectors/mcp", { method: "initialize" });
    await before("POST", "connectors/mcp", { method: "tools/list" });
    await before("POST", "mcp-call", call("crm", "find"));
    expect(saw()).toBeNull();
  });

  it("is marked by the rest of the messenger route", async () => {
    const { before, saw } = fixture();
    await before("POST", "messenger", { action: "stop_messages" });
    expect(saw()).toBe("route");
  });

  it.each([
    ["a tool the mark did not list", {}, call("crm", "export")],
    ["a connection with no mark", {}, call("mail", "find")],
    ["an act-only mark", { marks: () => [{ ...MARK, mark: "act" as const }] }, call("crm", "find")],
    ["a lent connection of the same name", { connects: () => false }, call("crm", "find")],
    ["a listed tool that now changes something", { classOf: () => "write" as const }, call("crm", "find")],
    ["a resource, which no mark lists", {}, call("crm", "resources/read")],
    ["a call that cannot be read", {}, { server: "crm" }],
  ])("is marked by %s", async (_name, over, body) => {
    const { before, saw } = fixture(over);
    expect(await before("POST", "mcp-call", body)).toBe(true);
    expect(saw()).toBe("connection");
  });

  it("is marked by a call to a connected app, which no mark lists", async () => {
    const { before, saw } = fixture();
    await before("POST", "connectors/mcp", { method: "tools/call", params: { name: "find" } });
    expect(saw()).toBe("connection");
  });

  it("an ordinary bot is marked at its first work and says nothing; one without files, web and helpers speaks", () => {
    for (const [off, mark] of [[[], "engine"], [["files", "web"], "engine"], [["files", "web", "subagents"], null]] as const) {
      const { begin, saw, say, said } = fixture({ ownTools: () => engineHasOwnTools({ off, driverKind: "claudeAgent", inheritsUserConfig: false }) });
      begin();
      expect([saw(), say().ok, said.length]).toEqual([mark, mark === null, mark === null ? 1 : 0]);
    }
    expect(engineHasOwnTools({ off: ["files", "web", "subagents"], driverKind: "claudeAgent", inheritsUserConfig: true }), "what this machine's setup names").toBe(true);
    expect(engineHasOwnTools({ off: ["files", "web", "subagents"], driverKind: undefined, inheritsUserConfig: false }), "an engine nobody can tell").toBe(true);
  });

  it("is marked as the work begins where the engine runs commands or has tools of its own", () => {
    for (const [over, mark] of [[{ commands: () => true }, "command"], [{ ownTools: () => true }, "engine"], [{ ownTools: () => { throw new Error("unread"); } }, "engine"]] as const) {
      const { begin, saw, say } = fixture(over);
      begin();
      expect(saw()).toBe(mark);
      expect(say()).toEqual({ ok: false, why: "saw-more" });
    }
  });

  it("refuses the call when the mark cannot be written, and says nothing when it cannot be read", async () => {
    const writes = fixture();
    writes.breaks();
    expect(await writes.before("POST", "coordinate-bots", {})).toBe(false);
    const reads = fixture();
    reads.drops();
    expect(reads.say()).toEqual({ ok: false, why: "saw-more" });
    expect(reads.said).toEqual([]);
  });

  it("is each line's own", async () => {
    const { before, on, say } = fixture();
    await before("POST", "coordinate-bots", {});
    on("line-2");
    expect(say()).toEqual({ ok: true });
  });

  it("leaves alone a turn that is of no trigger", async () => {
    const { before, saw } = fixture({ lineOf: () => null });
    expect(await before("POST", "coordinate-bots", {})).toBe(true);
    expect(saw()).toBeNull();
  });
});

describe("what keeps it quiet", () => {
  it.each([
    ["mandate", { mandated: () => false }],
    ["mode", { speak: () => ({ ok: false as const, why: "mode" as const, afterMs: null }) }],
    ["quiet", { speak: () => ({ ok: false as const, why: "quiet" as const, afterMs: null }) }],
    ["limit", { speak: () => ({ ok: false as const, why: "limit" as const, afterMs: 10 }) }],
    ["unknown", { lineOf: () => null }],
    ["unknown", { mandated: () => { throw new Error("unread"); } }],
  ])("%s", (why, over) => {
    expect(fixture(over).say()).toEqual({ ok: false, why });
  });

  it("is a channel that fell, which has no group", () => {
    const { on, say, said } = fixture();
    on("line-1", null);
    expect(say()).toEqual({ ok: false, why: "mode" });
    expect(said).toEqual([]);
  });
});
