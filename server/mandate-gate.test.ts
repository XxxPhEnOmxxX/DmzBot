import { describe, expect, it, vi } from "vitest";

import type { ActionAsk, MandateAnswer } from "../shared/mandate.ts";
import { HOLD_READ_TOOLS } from "./browser/dispatch.ts";
import { HELD_ROUTES } from "./host/held-actions.ts";
import { createMandateGate, describesDoor } from "./mandate-gate.ts";

const turn = { botId: "b", threadId: "t", generation: "g" };

function gate(options: { attended?: boolean; answer?: MandateAnswer; broken?: boolean; messengerTurn?: boolean } = {}) {
  const ask = vi.fn((_action: ActionAsk): MandateAnswer => options.answer ?? { kind: "allow" });
  const unattended = () => {
    if (options.broken) throw new Error("boom");
    return options.attended ? null : { override: () => undefined };
  };
  return { ask, gate: createMandateGate({ mandates: { unattended, ask, turnedDown: () => null }, generationOf: () => "g", roomOf: () => "room", triggerKind: () => "webhook", messengerTurn: () => options.messengerTurn === true }) };
}

const send = { tool: "GMAIL_SEND_EMAIL", server: "composio", args: {} };
const read = { tool: "GMAIL_FETCH_EMAILS", server: "composio", args: {} };
const refused: MandateAnswer = { kind: "refuse", reason: "outside-mandate", message: "Not allowed." };

describe("the door of a turn nobody watches", () => {
  it("leaves a turn a person asked for to the other doors, and asks nothing", () => {
    const f = gate({ attended: true });
    expect(f.gate.calls(turn, [send])).toBeNull();
    expect(f.gate.route(turn, "/api/internal/memory/log", { text: "x" })).toBeNull();
    expect(f.ask).not.toHaveBeenCalled();
  });

  it("lets reading go without asking the mandate", () => {
    const f = gate({ answer: refused });
    expect(f.gate.calls(turn, [read])).toEqual({ ok: true });
    for (const path of ["tool-result", "notifications/read", "thread-title"]) expect(f.gate.route(turn, `/api/internal/${path}`, {})).toBeNull();
    expect(f.gate.route(turn, "/api/internal/post-to-room", { groupId: "room" })).toBeNull();
    expect(f.ask).not.toHaveBeenCalled();
  });

  it("asks per call before anything runs, and the first refusal refuses the batch", () => {
    const f = gate({ answer: refused });
    expect(f.gate.calls(turn, [read, send])).toEqual({ ok: false, text: "Not allowed." });
    expect(f.ask).toHaveBeenCalledWith({ ...turn, cls: "send-pay", tool: "GMAIL_SEND_EMAIL", server: "composio", args: {} });
    expect(f.gate.route(turn, "/api/internal/memory/log", { text: "x" })).toBe("Not allowed.");
    expect(f.gate.route(turn, "/api/internal/profile-requests", {})).toBe("Not allowed.");
  });

  it("asks the mandate for a look change too: nobody asked for this turn, so there is no own look", () => {
    const f = gate({ answer: refused });
    expect(f.gate.route(turn, "/api/internal/app-settings", { action: "set", id: "theme", value: "x" })).toBe("Not allowed.");
  });

  it("lets the turn that answers a messenger pass that conversation on, and asks the mandate for any other call of that tool", () => {
    const path = "/api/internal/messenger", pass = { action: "transfer", to: "Stock" }, f = gate({ answer: refused, messengerTurn: true });
    expect(f.gate.route(turn, path, pass)).toBeNull();
    expect(f.ask).not.toHaveBeenCalled();
    expect(f.gate.route(turn, path, { action: "stop_messages" })).toBe("Not allowed.");
    expect(f.ask).toHaveBeenCalledWith(expect.objectContaining({ cls: "write", tool: "messenger", args: { action: "elsewhere", asked: "stop_messages" } }));
    expect(gate({ answer: refused }).gate.route(turn, path, pass)).toBe("Not allowed.");
  });

  // 2026-12-27-89: with nobody there the request is how the work says what it lacks; it connects nothing.
  it("lets a turn with nobody there ask for a connection, whatever its mandate refuses", () => {
    const f = gate({ answer: refused });
    expect(f.gate.route(turn, "/api/internal/connection-requests", { item: "browser", reason: "r" })).toBeNull();
    expect(f.gate.route(turn, "/api/internal/app-settings", { action: "set", id: "tools" })).toBe("Not allowed.");
  });

  it("lets through what the mandate allows", () => {
    const f = gate();
    expect(f.gate.calls(turn, [send])).toEqual({ ok: true });
    expect(f.gate.route(turn, "/api/internal/trigger-requests", { action: "create", kind: "schedule" })).toBeNull();
    expect(f.ask).toHaveBeenCalledTimes(2);
  });

  it("asks the mandate for a change of look too: nobody's own look is being tried on", () => {
    const f = gate({ answer: refused });
    expect(f.gate.route(turn, "/api/internal/app-settings", { action: "set", id: "theme", value: "x" })).toBe("Not allowed.");
    expect(f.ask).toHaveBeenCalledTimes(1);
  });

  it("leaves a public page to its route, which knows the pages the mandate names", () => {
    const f = gate({ answer: refused });
    expect(f.gate.route(turn, "/api/internal/pages/publish", { path: "site", visibility: "public" })).toBeNull();
    expect(f.ask).not.toHaveBeenCalled();
    expect(f.gate.route(turn, "/api/internal/pages/publish", { path: "site" })).toBe("Not allowed.");
    expect(f.gate.route(turn, "/api/internal/pages/publish", { path: "site", visibility: "owner" })).toBe("Not allowed.");
  });

  it("gives way on that one route only: visibility public opens no other", () => {
    const f = gate({ answer: refused });
    const others = Object.keys(HELD_ROUTES).filter((path) => path !== "/api/internal/pages/publish");
    for (const path of others) {
      expect([path, f.gate.route(turn, path, { action: "publish", visibility: "public" })]).toEqual([path, f.gate.route(turn, path, { action: "publish" })]);
    }
    for (const path of ["apps/publish", "share", "pages/unpublish"]) expect(f.gate.route(turn, `/api/internal/${path}`, { action: "publish", visibility: "public" })).toBe("Not allowed.");
    expect(f.gate.route(turn, "/api/internal/page-links", { action: "new_address", visibility: "public" })).toBe("Not allowed.");
  });

  it("refuses what could only go on with a card, whatever the mandate says", () => {
    const f = gate();
    expect(f.gate.route(turn, "/api/internal/bot-deletion-requests", {})).toContain("needs a person");
    expect(f.gate.route(turn, "/api/internal/skills/stage", { action: "import" })).toContain("needs a person");
    expect(f.gate.route(turn, "/api/internal/skills/stage", { action: "create" })).toBeNull();
  });

  it("says a turn is the mandate's only while one runs", () => {
    expect(gate().gate.unattended("b", "t")).toBe(true);
    expect(gate({ attended: true }).gate.unattended("b", "t")).toBe(false);
  });

  it("says whose the automation is and whether it gives access, and nothing when a person asked", () => {
    const givesAccess = vi.fn(() => true), ask = vi.fn();
    const made = (unattended: () => object | null) => createMandateGate({ mandates: { unattended: unattended as never, ask, turnedDown: () => null, givesAccess }, generationOf: () => "g", roomOf: () => "room", triggerKind: () => "webhook" });
    expect(made(() => ({ responsible: "p_ada" })).automation("b", "t", "create_bot")).toEqual({ responsible: "p_ada", givesAccess: true });
    expect(givesAccess).toHaveBeenCalledWith({ botId: "b", threadId: "t", generation: "g" }, "create_bot");
    expect(made(() => null).automation("b", "t", "create_bot")).toBeNull();
    expect(made(() => { throw new Error("boom"); }).automation("b", "t", "create_bot"), "what cannot be told gives nothing").toEqual({ responsible: null, givesAccess: false });
    expect(ask).not.toHaveBeenCalled();
  });

  it("refuses when the answer waits, and when it cannot be told", () => {
    expect(gate({ answer: { kind: "wait", pendingId: "p" } }).gate.calls(turn, [send])).toMatchObject({ ok: false });
    const broken = gate({ broken: true });
    expect(broken.gate.calls(turn, [send])).toMatchObject({ ok: false });
    expect(broken.gate.route(turn, "/api/internal/memory/log", { text: "x" })).toEqual(expect.any(String));
  });
});

describe("commands, files and the browser that reach the server", () => {
  const call = (name: string, args: Record<string, unknown> = {}) => ({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } });
  const browser = "/api/internal/browser/mcp", computer = "/api/internal/computer/mcp";

  it("lets looking go: the same closed list the browser keeps while a person holds it", () => {
    const f = gate({ answer: refused });
    // A tool added to that list has to be looked at here before it is free in an automation.
    expect([...HOLD_READ_TOOLS]).toEqual(["agent_browser_status", "agent_browser_snapshot", "agent_browser_screenshot", "agent_browser_read", "agent_browser_tabs"]);
    for (const name of HOLD_READ_TOOLS) expect(f.gate.route(turn, browser, call(name, name === "agent_browser_tabs" ? { action: "list" } : {}))).toBeNull();
    for (const name of ["screenshot", "get_screen_size"]) expect(f.gate.route(turn, computer, call(name))).toBeNull();
    expect(f.gate.route(turn, browser, { method: "tools/list" })).toBeNull();
    expect(f.ask).not.toHaveBeenCalled();
  });

  it("asks the native key for everything else, the unknown included", () => {
    const f = gate({ answer: refused });
    for (const one of [call("agent_browser_click"), call("agent_browser_navigate", { url: "https://example.test" }), call("agent_browser_read", { url: "https://example.test" }), call("agent_browser_tabs", { action: "new" }), call("agent_browser_something_new")]) {
      expect(f.gate.route(turn, browser, one)).toBe("Not allowed.");
    }
    expect(f.gate.route(turn, computer, call("exec"))).toBe("Not allowed.");
    expect(f.gate.route(turn, "/api/internal/vm-exec", { command: "ls" })).toBe("Not allowed.");
    expect(f.gate.route(turn, "/api/internal/skill-burgers/run", {})).toBe("Not allowed.");
    expect(f.ask.mock.calls.every(([action]) => action.cls === "native")).toBe(true);
    expect(describesDoor(browser)).toBe(true);
  });

  it("says nothing in a person's turn", () => {
    const f = gate({ attended: true });
    expect(f.gate.route(turn, "/api/internal/vm-exec", { command: "ls" })).toBeNull();
    expect(f.ask).not.toHaveBeenCalled();
  });
});

describe("what the door tells of its own refusals (2026-12-13-13)", () => {
  function heard(options: { attended?: boolean; answer?: MandateAnswer; broken?: boolean; deaf?: boolean } = {}) {
    const refused = vi.fn((..._told: unknown[]) => { if (options.deaf) throw new Error("no"); });
    const unattended = () => {
      if (options.broken) throw new Error("boom");
      return options.attended ? null : { override: () => undefined };
    };
    return { refused, gate: createMandateGate({ mandates: { unattended, ask: () => options.answer ?? { kind: "allow" }, turnedDown: () => null }, generationOf: () => "g", roomOf: () => "room", triggerKind: () => "webhook", refused }) };
  }
  const deletion = ["/api/internal/bot-deletion-requests", { botId: "x" }] as const;

  it("a bot deletion the mandate allows is its own refusal", () => {
    const { gate, refused } = heard();
    expect(gate.route(turn, ...deletion)).toMatch(/needs a person/);
    expect(refused).toHaveBeenCalledWith(turn, "propose_bot_deletion", "delete", "needs-person");
  });

  it("a check that fails is told as unchecked, and the call stays refused even when nothing can be told", () => {
    const { gate, refused } = heard({ broken: true });
    expect(gate.calls(turn, [send])).toMatchObject({ ok: false });
    expect(refused).toHaveBeenCalledWith(turn, "GMAIL_SEND_EMAIL", undefined, "unchecked");
    expect(heard({ broken: true, deaf: true }).gate.calls(turn, [send])).toMatchObject({ ok: false });
    expect(heard({ deaf: true }).gate.route(turn, ...deletion)).toMatch(/needs a person/);
  });

  it("says nothing of what the mandate refused or allowed, or of a person's turn", () => {
    for (const made of [heard({ answer: refused }), heard(), heard({ attended: true })]) {
      made.gate.calls(turn, [send, read]);
      expect(made.refused).not.toHaveBeenCalled();
    }
  });

  it("a skill import the mandate would allow is its own refusal too (Q881)", () => {
    for (const body of [{ action: "import" }, { action: "batch", skills: [{ action: "import" }] }]) {
      const { gate, refused: told } = heard();
      expect(gate.route(turn, "/api/internal/skills/stage", body)).toMatch(/needs a person/);
      expect(told.mock.calls, JSON.stringify(body)).toEqual([[turn, "skill_manage", "write", "needs-person"]]);
    }
    // What the mandate itself refused it records itself; a person's turn is not this door's.
    for (const made of [heard({ answer: refused }), heard({ attended: true })]) {
      made.gate.route(turn, "/api/internal/skills/stage", { action: "import" });
      expect(made.refused).not.toHaveBeenCalled();
    }
  });

  it("a click or a command it could not check is told too, and stays refused", () => {
    const { gate, refused } = heard({ broken: true });
    expect(gate.route(turn, "/api/internal/vm-exec", { command: "ls" })).toEqual(expect.any(String));
    expect(refused.mock.calls).toEqual([[turn, "vm_exec", undefined, "unchecked"]]);
  });
});

describe("a call of a person's own MCP server with nobody watching (2026-12-13-13, F4c1)", () => {
  const call = (f: ReturnType<typeof gate>, tool: string) => f.gate.route(turn, "/api/internal/mcp-call", { server: "crm", tool, arguments: { to: "x" } });
  function own(options: { saved?: "read" | "delete"; automation?: "read" | "grant-access" } = {}) {
    const ask = vi.fn((_action: ActionAsk): MandateAnswer => refused);
    const unattended = () => ({ override: () => options.automation });
    return { ask, gate: createMandateGate({ mandates: { unattended, ask, turnedDown: () => null }, generationOf: () => "g", roomOf: () => "room", triggerKind: () => "webhook", savedToolClass: () => options.saved }) };
  }

  it("lets a read go and asks for what changes something, naming the server and the tool", () => {
    const f = own();
    expect(call(f, "get_contacts")).toBeNull();
    expect(f.ask).not.toHaveBeenCalled();
    expect(call(f, "send_email")).toBe("Not allowed.");
    expect(f.ask).toHaveBeenCalledWith({ ...turn, cls: "send-pay", tool: "send_email", server: "crm", args: { to: "x" } });
  });

  it("goes by the automation's class, then the saved one", () => {
    expect(call(own({ saved: "read" }), "send_email")).toBeNull();
    const saved = own({ saved: "delete" });
    call(saved, "get_contacts");
    expect(saved.ask.mock.calls[0]![0].cls).toBe("delete");
    const automation = own({ saved: "delete", automation: "grant-access" });
    call(automation, "get_contacts");
    expect(automation.ask.mock.calls[0]![0].cls).toBe("grant-access");
  });

  it("takes no tool's name for a connected app's", () => {
    expect(call(own(), "COMPOSIO_SEARCH_TOOLS")).toBe("Not allowed.");
  });
});

describe("a call of several that waits", () => {
  const mail = (to: string) => ({ ...send, args: { to } });
  function each(answers: Record<string, MandateAnswer>) {
    const ask = vi.fn((action: ActionAsk): MandateAnswer => answers[(action.args as { to: string }).to]!);
    return { ask, gate: createMandateGate({ mandates: { unattended: () => ({ override: () => undefined }), ask, turnedDown: () => null }, generationOf: () => "g", roomOf: () => "room", triggerKind: () => "webhook" }) };
  }

  it("asks about all of them at once, so no yes is spent while another is still to be asked", () => {
    const f = each({ a: { kind: "wait", pendingId: "1" }, b: { kind: "wait", pendingId: "2" } });
    expect(f.gate.calls(turn, [mail("a"), mail("b")])).toMatchObject({ ok: false, text: expect.stringContaining("waiting for the person responsible") });
    expect(f.ask).toHaveBeenCalledTimes(2);
  });

  it("spends no yes when one of them had a no, and says which to leave out", () => {
    const ask = vi.fn((): MandateAnswer => ({ kind: "allow" }));
    const turnedDown = (action: ActionAsk) => ((action.args as { to: string }).to === "b" ? "to: b" : null);
    const made = createMandateGate({ mandates: { unattended: () => ({ override: () => undefined }), ask, turnedDown }, generationOf: () => "g", roomOf: () => "room", triggerKind: () => "webhook" });
    const verdict = made.calls(turn, [mail("a"), mail("b")]) as { ok: false; text: string };
    expect(verdict.ok).toBe(false);
    expect(verdict.text).toMatch(/nothing in this call ran.*GMAIL_SEND_EMAIL \(to: b\).*only the others/i);
    expect(ask).not.toHaveBeenCalled();
    expect(made.calls(turn, [mail("a")])).toEqual({ ok: true });
  });

  it("says no when any of them is refused", () => {
    const f = each({ a: { kind: "wait", pendingId: "1" }, b: refused });
    expect(f.gate.calls(turn, [mail("a"), mail("b")])).toEqual({ ok: false, text: "Not allowed." });
  });
});

describe("the door of a turn the server woke a bot for", () => {
  function woken(cards: string[], answer: MandateAnswer = refused) {
    const ask = vi.fn((action: ActionAsk): MandateAnswer => (cards.includes(action.tool) ? answer : { kind: "allow" })), needsPerson = vi.fn();
    const unattended = () => ({ override: () => undefined, woken: { opensCard: ({ tool }: ActionAsk) => cards.includes(tool), needsPerson } });
    return { ask, needsPerson, gate: createMandateGate({ mandates: { unattended, ask, turnedDown: () => null }, generationOf: () => "g", roomOf: () => "room", triggerKind: () => "webhook" }) };
  }
  const mail = (to: string) => ({ ...send, args: { to } });

  it("asks about a call of several as one, so its yes is for all of them", () => {
    const f = woken(["GMAIL_SEND_EMAIL"]);
    expect(f.gate.calls(turn, [read, mail("a"), mail("b")])).toEqual({ ok: false, text: "Not allowed." });
    expect(f.ask).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(f.ask.mock.calls[0]![0].args)).toMatch(/GMAIL_FETCH_EMAILS.*"a".*"b"/);
  });

  it("asks a call of one as it is, and says when it asks right before it goes", () => {
    const f = woken(["GMAIL_SEND_EMAIL"], { kind: "allow" });
    expect(f.gate.calls(turn, [mail("a")])).toEqual({ ok: true });
    expect(f.gate.calls(turn, [mail("a")], true)).toEqual({ ok: true });
    expect(f.ask.mock.calls.map(([one]) => [one.args, one.again])).toEqual([[{ to: "a" }, undefined], [{ to: "a" }, true]]);
  });

  it("holds what only a card of the person's does, and says so", () => {
    const f = woken([]);
    for (const [path, body] of [["bot-deletion-requests", {}], ["skills/stage", { action: "import" }], ["agent-links", { action: "invite" }]] as const) {
      expect(f.gate.route(turn, `/api/internal/${path}`, body), path).toMatch(/ask them to write here/);
    }
    expect(f.needsPerson).toHaveBeenCalledTimes(3);
    expect(f.gate.route(turn, "/api/internal/agent-links", { action: "list" })).toBeNull();
    expect(f.gate.route(turn, "/api/internal/profile-requests", {})).toBeNull();
  });
});
