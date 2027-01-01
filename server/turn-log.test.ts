import { describe, expect, it } from "vitest";
import { turnStartLogLine } from "./turn-log.ts";

describe("turnStartLogLine", () => {
  const turn = { botId: "bot-1", threadId: "thread-1", text: "call me at 555 0100", images: 0, depth: 0, card: false };

  it("says which conversation and how long the prompt was, never what it says", () => {
    expect(turnStartLogLine({ ...turn, spoken: false })).toBe("[dmz-turn] bot=bot-1 thread=thread-1 chars=19 images=0 depth=0 card=false");
  });

  it("marks a turn that came in on a call", () => {
    expect(turnStartLogLine({ ...turn, images: 1, card: true, spoken: true })).toBe("[dmz-turn] bot=bot-1 thread=thread-1 chars=19 (spoken) images=1 depth=0 card=true");
  });
});
