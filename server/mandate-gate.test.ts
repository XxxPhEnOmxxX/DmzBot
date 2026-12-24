import { describe, expect, it, vi } from "vitest";

import type { ActionAsk, MandateAnswer } from "../shared/mandate.ts";
import { createMandateGate } from "./mandate-gate.ts";

const turn = { botId: "b", threadId: "t", generation: "g" };

function gate(options: { attended?: boolean; answer?: MandateAnswer; broken?: boolean } = {}) {
  const ask = vi.fn((_action: ActionAsk): MandateAnswer => options.answer ?? { kind: "allow" });
  const unattended = () => {
    if (options.broken) throw new Error("boom");
    return options.attended ? null : { override: () => undefined };
  };
  return { ask, gate: createMandateGate({ mandates: { unattended, ask }, generationOf: () => "g", roomOf: () => "room", triggerKind: () => "webhook" }) };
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
    expect(f.gate.route(turn, "/api/internal/post-to-room", { group_id: "room" })).toBeNull();
    expect(f.ask).not.toHaveBeenCalled();
  });

  it("asks per call before anything runs, and the first refusal refuses the batch", () => {
    const f = gate({ answer: refused });
    expect(f.gate.calls(turn, [read, send])).toEqual({ ok: false, text: "Not allowed." });
    expect(f.ask).toHaveBeenCalledWith({ ...turn, cls: "send-pay", tool: "GMAIL_SEND_EMAIL", server: "composio" });
    expect(f.gate.route(turn, "/api/internal/memory/log", { text: "x" })).toBe("Not allowed.");
    expect(f.gate.route(turn, "/api/internal/profile-requests", {})).toBe("Not allowed.");
  });

  it("lets through what the mandate allows", () => {
    const f = gate();
    expect(f.gate.calls(turn, [send])).toEqual({ ok: true });
    expect(f.gate.route(turn, "/api/internal/trigger-requests", { action: "create", kind: "schedule" })).toBeNull();
    expect(f.ask).toHaveBeenCalledTimes(2);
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

  it("refuses when the answer waits, and when it cannot be told", () => {
    expect(gate({ answer: { kind: "wait", pendingId: "p" } }).gate.calls(turn, [send])).toMatchObject({ ok: false });
    const broken = gate({ broken: true });
    expect(broken.gate.calls(turn, [send])).toMatchObject({ ok: false });
    expect(broken.gate.route(turn, "/api/internal/memory/log", { text: "x" })).toEqual(expect.any(String));
  });
});
