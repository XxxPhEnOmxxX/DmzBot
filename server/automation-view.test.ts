// Who sees what of one automation (ADR 0027): the spec's table, case by case.
import { describe, expect, it } from "vitest";

import { automationView, type AutomationFacts } from "./automation-view.ts";

/** Someone else's automation, made on the screen, on a bot this person neither manages nor made. */
const screen: AutomationFacts = { authorless: false, mine: false, manages: false, anothersOwnBot: false, originHidden: false };
const view = (facts: Partial<AutomationFacts>) => automationView({ ...screen, ...facts });

describe("one automation for one person", () => {
  it("is whole for its author, wherever it was born", () => {
    expect(view({ mine: true })).toBe("full");
    expect(view({ mine: true, originHidden: true, anothersOwnBot: true })).toBe("full");
    expect(view({ mine: true, groupRoom: "unread" })).toBe("full");
  });

  it("is a summary to who manages the bot, and nothing to anyone else", () => {
    expect(view({ manages: true })).toBe("summary");
    expect(view({})).toBe("none");
  });

  it("is nothing to who manages it when it was born where they don't read, or lives on another person's own DmzBot", () => {
    expect(view({ manages: true, originHidden: true })).toBe("none");
    expect(view({ manages: true, anothersOwnBot: true })).toBe("none");
  });

  it("of a room, is whole for who reads the room and nothing otherwise, who manages included", () => {
    expect(view({ groupRoom: "reads" })).toBe("full");
    expect(view({ groupRoom: "unread", manages: true })).toBe("none");
  });

  it("with no author stays whole, unless born where this person doesn't read", () => {
    expect(view({ authorless: true })).toBe("full");
    expect(view({ authorless: true, originHidden: true, manages: true })).toBe("none");
    expect(view({ authorless: true, anothersOwnBot: true })).toBe("none");
  });
});
