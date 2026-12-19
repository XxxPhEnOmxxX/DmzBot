import { describe, expect, it } from "vitest";

import "./server-line-packs.ts";
import { botApiHeldReason } from "./routine-held-reasons.ts";

describe("why a Bot API conversation's card is held", () => {
  it("says the call came in through the Bot API, in the conversation's language, and never that the routine is from before an update", () => {
    const english = botApiHeldReason("en", true);
    expect(english).toBe("This call came in through the Bot API, so it can only answer from what this bot already knows.");
    expect(english).not.toMatch(/before this update/);
    expect(botApiHeldReason("pt-br", true)).toMatch(/API do bot/);
    expect(botApiHeldReason("pt-br", true)).not.toBe(english);
  });

  it("gives no reason outside a routine's Bot API turn", () => {
    expect(botApiHeldReason("en", false)).toBeUndefined();
  });
});
