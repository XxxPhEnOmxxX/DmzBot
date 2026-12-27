import { describe, expect, it } from "vitest";

import { namesNoConversation } from "./notification-click";

describe("namesNoConversation", () => {
  it("is a spend alert without a conversation, or any disk warning", () => {
    expect(namesNoConversation({ kind: "spend", threadId: "" })).toBe(true);
    expect(namesNoConversation({ kind: "spend", threadId: "t-1" })).toBe(false);
    expect(namesNoConversation({ kind: "disk", threadId: "" })).toBe(true);
    expect(namesNoConversation({ kind: "backup", threadId: "" })).toBe(true);
    expect(namesNoConversation({ kind: "done", threadId: "" })).toBe(false);
  });
});
