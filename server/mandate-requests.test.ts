import { describe, expect, it, vi } from "vitest";

import type { ActionAsk, MandateAnswer } from "../shared/mandate.ts";
import type { RuntimeEvent } from "./contracts.ts";
import { createMandateRequests } from "./mandate-requests.ts";

type Asked = { cls: string; tool: string; server?: string };
type Opened = Extract<RuntimeEvent, { type: "request.opened" }>;

function door(opts: { person?: boolean; /** Nobody sees its cards. */ alone?: true; level?: "full" | "ask"; native?: "free" | "refused"; classes?: string[]; fails?: boolean; noServers?: boolean; saved?: Record<string, "read" | "write" | "delete">; automation?: "read" | "delete"; waits?: { settled: Promise<unknown>; again: "allow" | "refuse" }; gone?: () => boolean } = {}) {
  const asked: Asked[] = [], answered: Array<{ behavior: string; message?: string }> = [], said: string[] = [], interrupted: string[] = [], held: string[] = [], decided: unknown[] = [], calls: unknown[] = [];
  const requests = createMandateRequests({
    mandates: {
      unattended: () => (opts.person ? null : { override: () => opts.automation }),
      nativeFree: () => (opts.person ? null : opts.native === "free"),
      ask: (action) => {
        if (opts.fails) throw new Error("no");
        calls.push(action.args);
        if (opts.waits) {
          if (action.pendingId === undefined) return { kind: "wait", pendingId: "p1" };
          asked.push({ cls: action.cls, tool: action.tool });
          return opts.waits.again === "allow" ? { kind: "allow" } : { kind: "refuse", reason: "no-answer", message: "Nobody approved this." };
        }
        asked.push({ cls: action.cls, tool: action.tool, ...(action.server ? { server: action.server } : {}) });
        const allowed = action.cls === "native" ? opts.native === "free" : (opts.classes ?? []).includes(action.cls);
        return allowed ? { kind: "allow" } : { kind: "refuse", reason: "outside-mandate", message: "Not authorised." };
      },
    },
    settled: () => (opts.waits?.settled ?? Promise.resolve()) as Promise<never>,
    told: (id) => { held.push(`told ${id}`); },
    claim: (id) => { held.push(`claim ${id}`); return () => { held.push(`release ${id}`); }; },
    generationOf: () => "g1", unseen: () => opts.alone === true,
    level: () => opts.level ?? "full",
    ownServers: () => (opts.noServers ? {} : { crm: {} }),
    savedToolClass: (names, tool) => (names.join() === "crm" ? opts.saved?.[tool] : undefined),
    adapter: () => ({ respondToRequest: async (_thread, _request, decision) => { answered.push(decision); return "allowed-once"; }, interruptTurn: async (thread) => { interrupted.push(thread); } }),
    stale: () => opts.gone?.() ?? false,
    release: () => { held.push("watchdog released"); },
    notRun: () => {},
    decide: (row) => decided.push(row),
  });
  const send = async (tool: string, more: Partial<Record<string, unknown>> = {}) => {
    const event = { type: "request.opened", requestType: "permission", requestId: "r1", threadId: "t1", turnId: "u1", tool, summary: tool, ...more } as unknown as Extract<RuntimeEvent, { type: "request.opened" }>;
    const taken = requests.answers(event, { id: "b1", name: "Clive", modelSelection: { instanceId: "claude" } }, (line) => said.push(line.tool.name));
    if (taken) await vi.waitFor(() => expect(answered.length + interrupted.length).toBeGreaterThan(0));
    return { taken, answer: answered.pop()?.behavior };
  };
  const open = async (tool: string, more: Partial<Opened> = {}) => requests.answers({ type: "request.opened", requestType: "permission", requestId: "r1", threadId: "t1", turnId: "u1", tool, summary: tool, ...more } as never, { id: "b1", name: "Clive", modelSelection: { instanceId: "claude" } }, () => {});
  return { requests, send, open, held, answered, interrupted, asked, calls, decided, turn: () => requests.engineTurn("b1", "t1", opts.level ?? "full"), level: () => requests.engineTurn("b1", "t1", opts.level ?? "full").approvalMode };
}

describe("a permission request in a turn nobody watches", () => {
  it("writes its verdict in the decision log as taken with nobody at the keyboard", async () => {
    const { send, decided } = door({ classes: [] });
    await send("Bash");
    expect(decided).toEqual([expect.objectContaining({ decision: "auto-denied", source: "routine", unattended: true })]);
  });

  it("leaves a person's turn alone", async () => {
    const { send, asked } = door({ person: true });
    expect(await send("Bash")).toEqual({ taken: false, answer: undefined });
    expect(asked).toEqual([]);
  });

  it("treats a command, a file and anything it does not know as native, refused unless the mandate frees it", async () => {
    const { send, asked } = door();
    for (const tool of ["Bash", "Write", "something_new"]) expect((await send(tool)).answer).toBe("deny");
    expect((await send("odd", { requestType: "a-kind-nobody-knows" })).answer).toBe("deny");
    expect(asked.map((one) => one.cls)).toEqual(["native", "native", "native", "native"]);
  });

  it("with native free, lets through only what the bot's level would approve without a card", async () => {
    expect((await door({ native: "free", level: "full" }).send("Bash")).answer).toBe("allow");
    expect((await door({ native: "free", level: "ask" }).send("Bash")).answer).toBe("deny");
  });

  it("asks the mandate for the person's own MCP server, and reading is free", async () => {
    const { send, asked } = door({ classes: ["write"] });
    expect((await send("mcp__crm__list_leads")).answer).toBe("allow");
    expect((await send("mcp__crm__update_lead")).answer).toBe("allow");
    expect((await send("mcp__crm__delete_lead")).answer).toBe("deny");
    expect(asked).toEqual([{ cls: "write", tool: "update_lead", server: "crm" }, { cls: "delete", tool: "delete_lead", server: "crm" }]);
  });

  it("goes by the class the owner saved for the tool, under the automation's own", async () => {
    const saved = door({ saved: { get_lead: "delete", send_report: "read" } });
    expect((await saved.send("mcp__crm__get_lead")).answer).toBe("deny");
    expect((await saved.send("mcp__crm__send_report")).answer).toBe("allow");
    expect(saved.asked).toEqual([{ cls: "delete", tool: "get_lead", server: "crm" }]);
    expect((await door({ saved: { get_lead: "delete" }, automation: "read" }).send("mcp__crm__get_lead")).answer).toBe("allow");
  });

  it("takes a name of the person's own server for no one else's", async () => {
    for (const name of ["COMPOSIO_SEARCH_TOOLS", "mcp__data__data_sql"]) {
      expect((await door().send(`mcp__crm__${name}`)).answer, name).toBe("deny");
    }
  });

  it("leaves DmzBot's own tools to their routes, and reads the computer freely", async () => {
    const { send, asked } = door();
    expect((await send("mcp__agents__memory_log")).answer).toBe("allow");
    expect((await send("mcp__browser__agent_browser_click")).answer).toBe("allow");
    expect((await send("mcp__computer__screenshot")).answer).toBe("allow");
    expect(asked).toEqual([]);
    expect((await send("mcp__computer__click")).answer).toBe("deny");
    expect(asked).toEqual([{ cls: "native", tool: "click", server: "computer" }]);
  });

  it("puts no question to anyone where nobody would see it: the bot is told to ask in its answer", async () => {
    const { requests, send, answered } = door({ alone: true });
    expect(requests).toBeDefined();
    expect(await send("ask_user", { requestType: "question" })).toEqual({ taken: true, answer: "answer" });
    expect(await send("AskUserQuestion", { questions: [{ question: "Which?" }] })).toEqual({ taken: true, answer: "answer" });
    expect(answered).toEqual([]);
  });

  it("leaves a question to the person's answer, as before: answering one is not an action", async () => {
    const { send, asked } = door();
    expect(await send("ask_user", { requestType: "question" })).toEqual({ taken: false, answer: undefined });
    expect((await send("AskUserQuestion", { questions: [{ question: "Which?" }] })).taken).toBe(false);
    expect(asked).toEqual([]);
  });

  it("refuses when it cannot decide", async () => {
    expect((await door({ fails: true, native: "free" }).send("Bash")).answer).toBe("deny");
  });
});

describe("a request that waits for the responsible", () => {
  const later = () => { let go!: () => void; const settled = new Promise<void>((resolve) => { go = resolve; }); return { settled, go }; };

  it("is left unanswered until they answer, then allowed or refused, with the watchdog told it waits", async () => {
    for (const again of ["allow", "refuse"] as const) {
      const { settled, go } = later();
      const f = door({ waits: { settled, again } });
      expect(await f.open("Bash")).toBe(true);
      expect(f.answered).toEqual([]);
      expect(f.held).toEqual(["claim p1"]);
      go();
      await vi.waitFor(() => expect(f.held).toContain("release p1"));
      expect(f.answered.map((one) => one.behavior)).toEqual([again === "allow" ? "allow" : "deny"]);
      expect(f.held).toEqual(["claim p1", "watchdog released", "told p1", "release p1"]);
    }
  });

  it("keeps the yes unused and the turn alone when the engine already gave up the request", async () => {
    const { settled, go } = later();
    const f = door({ waits: { settled, again: "allow" } });
    await f.open("Bash");
    f.requests.resolved({ threadId: "t1", requestId: "r1" });
    go();
    await vi.waitFor(() => expect(f.held).toContain("release p1"));
    expect(f.answered).toEqual([]);
    expect(f.asked).toEqual([]);
    expect(f.interrupted).toEqual([]);
    expect(f.held).toEqual(["claim p1", "release p1"]);
  });

  it("answers only the request still open when the engine raised the given-up one again under the same id", async () => {
    const { settled, go } = later();
    const f = door({ waits: { settled, again: "allow" } });
    await f.open("Bash");
    f.requests.resolved({ threadId: "t1", requestId: "r1" });
    await f.open("Bash");
    go();
    await vi.waitFor(() => expect(f.held.filter((one) => one === "release p1")).toHaveLength(2));
    expect(f.answered.map((one) => one.behavior)).toEqual(["allow"]);
    expect(f.asked).toHaveLength(1);
  });

  it("tells two commands apart by the whole line, not by the shortened words that describe them", async () => {
    const f = door();
    await f.open("Bash", { summary: "rm -rf ./a…", commandLine: "rm -rf ./a ./b" });
    await f.open("Bash", { summary: "rm -rf ./a…", commandLine: "rm -rf ./a ./c" });
    expect(f.calls[0]).not.toEqual(f.calls[1]);
  });

  it("answers nothing to a turn that is gone, and leaves the answer to be told later", async () => {
    const { settled, go } = later();
    let gone = false;
    const f = door({ waits: { settled, again: "allow" }, gone: () => gone });
    await f.open("Bash");
    gone = true;
    go();
    await vi.waitFor(() => expect(f.held).toContain("release p1"));
    expect(f.answered).toEqual([]);
    expect(f.held).toEqual(["claim p1", "release p1"]);
  });
});

describe("the level the engine runs at", () => {
  it("is Ask where the server has to see each request, and the bot's own otherwise", () => {
    expect(door().level()).toBe("ask");
    expect(door({ native: "free" }).level()).toBe("ask"); // an own MCP server still has to ask
    expect(door({ native: "free", noServers: true }).level()).toBe("full");
    expect(door({ person: true }).level()).toBe("full");
  });
});

describe("an engine that does not ask for its own tools", () => {
  it("is told to ask when nobody watches and the mandate does not free them", () => {
    expect(door().turn()).toEqual({ approvalMode: "ask", nativeAsks: true });
    expect(door({ native: "free" }).turn()).toEqual({ approvalMode: "ask" }); // only the own MCP server asks
    expect(door({ native: "free", noServers: true }).turn()).toEqual({ approvalMode: "full" });
    expect(door({ person: true }).turn()).toEqual({ approvalMode: "full", watched: true });
  });

  it("has the request it then raises judged as native", async () => {
    const { send, asked } = door();
    expect((await send("bash [0123456789abcdef]: cat mcp__crm__x")).answer).toBe("deny");
    expect(asked.map((one) => one.cls)).toEqual(["native"]);
  });
});

describe("Pi's question about the person's own MCP server", () => {
  const PI = { provider: "pi" };

  it("is judged by the tool's class, never as a command", async () => {
    const { send, asked } = door({ classes: ["write"] });
    expect((await send("Allow crm:list_leads?", PI)).answer).toBe("allow");
    expect((await send("Allow crm:update_lead?", PI)).answer).toBe("allow");
    expect((await send("Allow crm:delete_lead?", PI)).answer).toBe("deny");
    expect(asked).toEqual([{ cls: "write", tool: "update_lead", server: "crm" }, { cls: "delete", tool: "delete_lead", server: "crm" }]);
  });

  it("goes by the class the owner saved", async () => {
    const { send, asked } = door({ saved: { get_lead: "delete" } });
    expect((await send("Allow crm:get_lead?", PI)).answer).toBe("deny");
    expect(asked).toEqual([{ cls: "delete", tool: "get_lead", server: "crm" }]);
  });

  it("stays native for another engine, or for a server the bot does not have", async () => {
    const { send, asked } = door();
    expect((await send("Allow crm:list_leads?", { provider: "opencode" })).answer).toBe("deny");
    expect((await send("Allow other:list_leads?", PI)).answer).toBe("deny");
    expect(asked.map((one) => one.cls)).toEqual(["native", "native"]);
  });
});

describe("a permission request in a turn the server woke a bot for", () => {
  const event = (more: object = {}) => ({ type: "request.opened", requestType: "permission", requestId: "r1", threadId: "t1", turnId: "u1", tool: "Bash", summary: "ls", ...more }) as unknown as Opened;
  const bot = { id: "b1", name: "Clive", modelSelection: { instanceId: "claude" } };
  function woken(answer: MandateAnswer, person = false, free: boolean | null = null) {
    const asked: ActionAsk[] = [], answered: unknown[] = [], said: string[] = [];
    const requests = createMandateRequests({
      mandates: { unattended: () => (person ? null : { override: () => undefined, woken: { opensCard: () => false, needsPerson: () => {} } }), nativeFree: () => free, ask: (action) => { asked.push(action); return answer; } },
      settled: () => new Promise(() => {}), told: () => {}, claim: () => () => {}, generationOf: () => "g1", level: () => "ask", ownServers: () => ({}), savedToolClass: () => undefined,
      adapter: () => ({ respondToRequest: async (_thread, _request, decision) => { answered.push(decision); return "allowed-once"; }, interruptTurn: async () => {} }), stale: () => false, release: () => {}, notRun: () => {}, decide: () => {},
    });
    return { requests, asked, answered, say: (line: { tool: { name: string } }) => said.push(line.tool.name) };
  }

  it("meets the bot's level and what the person saved first, and only what would open a card is asked", async () => {
    const f = woken({ kind: "refuse", reason: "asks-first", message: "Waits for them." });
    expect(f.requests.engineTurn("b1", "t1", "edits")).toEqual({ approvalMode: "edits", watched: true });
    expect(f.requests.answers(event(), bot, f.say)).toBe(false);
    expect(f.requests.inPlaceOfCard(event(), bot, f.say)).toBe(true);
    expect(f.asked).toMatchObject([{ cls: "native", tool: "Bash", args: { command: "ls" }, opensCard: true }]);
    await vi.waitFor(() => expect(f.answered).toEqual([{ behavior: "deny", message: "Waits for them." }]));
  });

  it("asks the mandate before the bot's level where nobody stands behind it, whatever was always allowed", async () => {
    const f = woken({ kind: "refuse", reason: "unknown-mandate", message: "No authorisation." }, false, false);
    expect(f.requests.engineTurn("b1", "t1", "full")).toEqual({ approvalMode: "ask", nativeAsks: true });
    expect(f.requests.answers(event(), bot, f.say)).toBe(true);
    await vi.waitFor(() => expect(f.answered).toEqual([{ behavior: "deny", message: "No authorisation." }]));
    expect(f.asked).toMatchObject([{ cls: "native", tool: "Bash" }]);
  });

  it("goes on with a yes, and leaves a question and a person's turn their card", async () => {
    const f = woken({ kind: "allow" });
    expect(f.requests.inPlaceOfCard(event(), bot, f.say)).toBe(true);
    await vi.waitFor(() => expect(f.answered).toEqual([{ behavior: "allow" }]));
    expect(f.requests.inPlaceOfCard(event({ requestType: "question" }), bot, f.say)).toBe(false);
    expect(woken({ kind: "allow" }, true).requests.inPlaceOfCard(event(), bot, f.say)).toBe(false);
  });
});
