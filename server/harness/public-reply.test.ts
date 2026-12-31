import { describe, expect, it } from "vitest";

import type { RuntimeEvent } from "../contracts.ts";
import { addHeldSecretScrubber, HELD_SECRET_MASK, redactSecretsInText } from "../redact.ts";
import { publicReplyEvent, savedReplyText } from "./public-reply.ts";

const words = (delta: string): RuntimeEvent =>
  ({ eventId: "e1", provider: "fake", threadId: "t", createdAt: "", turnId: "turn-1", itemId: "turn-1:m1", type: "content.delta", streamKind: "assistant_text", delta }) as RuntimeEvent;

describe("a reply as it goes out", () => {
  it("carries a finished reply's text as its saved message holds it, and the bus's own copy is untouched", () => {
    const text = "Done. <dmzbot-goal>{\"status\":\"done\"}</dmzbot-goal> Key sk-ant-api03-abcdefghijklmnopqrstuvwxyz";
    const completed = { ...words(""), type: "item.completed", itemType: "assistant_text", text } as RuntimeEvent;
    const sent = publicReplyEvent(completed);
    expect(sent.type === "item.completed" && sent.itemType === "assistant_text" && sent.text).toBe(redactSecretsInText("Done.  Key sk-ant-api03-abcdefghijklmnopqrstuvwxyz"));
    expect(savedReplyText("plain words")).toBe("plain words");
    expect(completed.type === "item.completed" && completed.itemType === "assistant_text" && completed.text).toBe(text);
  });

  it("masks a finished reply for its own bot only", () => {
    const remove = addHeldSecretScrubber((text, botId) => botId === "owner" ? text.replaceAll("apple", HELD_SECRET_MASK) : text);
    try {
      const completed = { ...words(""), type: "item.completed", itemType: "assistant_text", text: "The word is apple." } as RuntimeEvent;
      const own = publicReplyEvent(completed, undefined, "owner");
      const other = publicReplyEvent(completed, undefined, "other");
      expect(own.type === "item.completed" && own.itemType === "assistant_text" && own.text).toBe(`The word is ${HELD_SECRET_MASK}.`);
      expect(other.type === "item.completed" && other.itemType === "assistant_text" && other.text).toBe("The word is apple.");
    } finally { remove(); }
  });

  it("names a room reply's speaker on its words, and nothing on a direct chat's or on thinking", () => {
    const said = words("Hi ");
    expect(publicReplyEvent(said, "b2")).toMatchObject({ botId: "b2", delta: "Hi " });
    expect(publicReplyEvent(said)).toBe(said);
    const thinking = { ...said, streamKind: "reasoning_text" } as RuntimeEvent;
    expect(publicReplyEvent(thinking, "b2")).toBe(thinking);
  });
});

describe("a live step of a tool whose answer a card shows", () => {
  const step = (type: "item.started" | "item.completed", itemId: string, more: object) => ({ eventId: `${type}-${itemId}`, type, itemType: "tool", itemId, threadId: "t1", createdAt: "2026-12-31T00:00:00.000Z", ...more }) as unknown as RuntimeEvent;

  it("goes without its input and its answer, and no other step does", () => {
    expect(publicReplyEvent(step("item.started", "a", { title: "mcp__agents__propose_team_setup", input: "erp" }))).not.toHaveProperty("input");
    const other = step("item.started", "b", { title: "WebFetch", input: "a url" });
    expect(publicReplyEvent(other)).toBe(other);
    expect(publicReplyEvent(step("item.completed", "a", { ok: true, output: "Left out: erp" }))).not.toHaveProperty("output");
    const done = step("item.completed", "b", { ok: true, output: "a page" });
    expect(publicReplyEvent(done)).toBe(done);
  });
});
