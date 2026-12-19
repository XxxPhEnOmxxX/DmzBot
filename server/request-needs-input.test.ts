import { describe, expect, it } from "vitest";
import type { WireMessage } from "../shared/wire.ts";
import { requestNeedsInput } from "./request-needs-input.ts";

const reply: WireMessage = { id: "reply", role: "bot", kind: "text", text: "reply", at: 2, parentId: "source",
  turnId: "turn-one", requestMessageId: "source", turnTerminal: true };

describe("request needs input", () => {
  it("lets a completed run settle while its durable question stays open", () => {
    const card = { ...reply, card: { title: "Question", subtitle: "Choose in the workspace", options: [], requestId: "question-id" } };
    expect(requestNeedsInput(card)).toBe(false);
    expect(requestNeedsInput({ ...card, card: { ...card.card, answered: "done" } })).toBe(false);
    expect(requestNeedsInput({ ...card, card: { ...card.card, expired: true } })).toBe(false);
    const secret = { ...reply, secret: { target: "openaiImageApiKey" as const, label: "Key", description: "", placeholder: "", helpUrl: "", requestKey: "key" } };
    expect(requestNeedsInput(secret)).toBe(true);
    expect(requestNeedsInput({ ...secret, secret: { ...secret.secret, superseded: true } })).toBe(false);
    expect(requestNeedsInput({ ...card, card: { ...card.card, requestType: "permission", tool: "Bash" } })).toBe(true);
    expect(requestNeedsInput({ ...card, card: { ...card.card, requestType: "permission", tool: "Bash", expired: true } })).toBe(false);
  });
});
