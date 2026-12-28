import { describe, expect, it } from "vitest";

import { hasBrowser } from "./connections.ts";
import type { BotRecord } from "./store.ts";
import { withOnly } from "./testing/bot-with-everything.ts";

const bot = { id: "bot", name: "Bot" } as BotRecord;

describe("what a bot has", () => {
  it("has no browser once someone turned it off, connected or not", () => {
    expect(hasBrowser({ ...bot, browser: false })).toBe(false);
    expect(hasBrowser(withOnly({ ...bot, browser: false }, "browser"))).toBe(false);
  });

  it("has the browser it has today until connections take effect", () => {
    expect(hasBrowser(bot)).toBe(true);
    expect(hasBrowser({ ...bot, browser: true })).toBe(true);
    expect(hasBrowser(withOnly(bot, "browser"))).toBe(true);
  });
});
