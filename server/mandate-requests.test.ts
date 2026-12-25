import { describe, expect, it, vi } from "vitest";

import type { RuntimeEvent } from "./contracts.ts";
import { createMandateRequests } from "./mandate-requests.ts";

type Asked = { cls: string; tool: string; server?: string };

function door(opts: { person?: boolean; level?: "full" | "ask"; native?: "free" | "refused"; classes?: string[]; fails?: boolean; noServers?: boolean; saved?: Record<string, "read" | "write" | "delete">; automation?: "read" | "delete" } = {}) {
  const asked: Asked[] = [], answered: Array<{ behavior: string; message?: string }> = [], said: string[] = [], interrupted: string[] = [];
  const requests = createMandateRequests({
    mandates: {
      unattended: () => (opts.person ? null : { override: () => opts.automation }),
      nativeFree: () => (opts.person ? null : opts.native === "free"),
      ask: (action) => {
        if (opts.fails) throw new Error("no");
        asked.push({ cls: action.cls, tool: action.tool, ...(action.server ? { server: action.server } : {}) });
        const allowed = action.cls === "native" ? opts.native === "free" : (opts.classes ?? []).includes(action.cls);
        return allowed ? { kind: "allow" } : { kind: "refuse", reason: "outside-mandate", message: "Not authorised." };
      },
    },
    generationOf: () => "g1",
    level: () => opts.level ?? "full",
    ownServers: () => (opts.noServers ? {} : { crm: {} }),
    savedToolClass: (names, tool) => (names.join() === "crm" ? opts.saved?.[tool] : undefined),
    adapter: () => ({ respondToRequest: async (_thread, _request, decision) => { answered.push(decision); return "allowed-once"; }, interruptTurn: async (thread) => { interrupted.push(thread); } }),
    stale: () => false,
    release: () => {},
    decide: () => {},
  });
  const send = async (tool: string, more: Partial<Record<string, unknown>> = {}) => {
    const event = { type: "request.opened", requestType: "permission", requestId: "r1", threadId: "t1", turnId: "u1", tool, summary: tool, ...more } as unknown as Extract<RuntimeEvent, { type: "request.opened" }>;
    const taken = requests.answers(event, { id: "b1", name: "Clive", modelSelection: { instanceId: "claude" } }, (line) => said.push(line.tool.name));
    if (taken) await vi.waitFor(() => expect(answered.length + interrupted.length).toBeGreaterThan(0));
    return { taken, answer: answered.pop()?.behavior };
  };
  return { send, asked, level: () => requests.engineLevel("b1", "t1", opts.level ?? "full") };
}

describe("a permission request in a turn nobody watches", () => {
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

describe("the level the engine runs at", () => {
  it("is Ask where the server has to see each request, and the bot's own otherwise", () => {
    expect(door().level()).toBe("ask");
    expect(door({ native: "free" }).level()).toBe("ask"); // an own MCP server still has to ask
    expect(door({ native: "free", noServers: true }).level()).toBe("full");
    expect(door({ person: true }).level()).toBe("full");
  });
});
