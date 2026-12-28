// When a person is asked again, and when the bot stops asking (2026-12-27-81, P8).
import { describe, expect, it } from "vitest";

import type { Demand } from "../../shared/demands.ts";
import { USUAL_FOLLOW_UPS } from "../../shared/follow-ups.ts";
import { nextAsk } from "./follow-up.ts";

const HOUR = 60 * 60_000, DAY = 24 * HOUR, NOW = 1_000 * DAY;
const demand = (patch: Partial<Demand>): Demand => ({
  id: "dorder2222", line: "line-1", owner: "clerk", unit: null, requester: { kind: "person", ref: "ana" }, origin: { kind: "person", source: "chat" },
  owes: "person", person: "ana", title: "Send the July order", need: "", label: "", status: "waiting", reason: "question", urgent: false, dueAt: null,
  nextCheckAt: NOW, asked: 1, askedAt: NOW, idleWakes: 0, quote: "", evidence: "", version: 1, createdAt: NOW, updatedAt: NOW, closedAt: null, ...patch,
});
const usual = { ...USUAL_FOLLOW_UPS, quietUntil: () => null };

describe("the next question", () => {
  it("comes a day after the first and three days after the second; three days after the third it stops", () => {
    expect(nextAsk(demand({}), usual, NOW)).toEqual({ at: NOW + DAY });
    expect(nextAsk(demand({ asked: 2 }), usual, NOW)).toEqual({ at: NOW + 3 * DAY });
    expect(nextAsk(demand({ asked: 3 }), usual, NOW)).toEqual({ at: NOW + 3 * DAY });
    expect(nextAsk(demand({ asked: 3 }), usual, NOW + 3 * DAY)).toBe("stop");
  });

  it("is now when its time passed, and at the end of the quiet hours it falls in", () => {
    expect(nextAsk(demand({}), usual, NOW + 5 * DAY)).toEqual({ at: NOW + 5 * DAY });
    const quiet = { ...usual, quietUntil: (at: number) => (at < NOW + DAY + 9 * HOUR ? NOW + DAY + 9 * HOUR : null) };
    expect(nextAsk(demand({}), quiet, NOW)).toEqual({ at: NOW + DAY + 9 * HOUR });
    expect(nextAsk(demand({}), quiet, NOW + DAY + HOUR)).toEqual({ at: NOW + DAY + 9 * HOUR });
    expect(nextAsk(demand({}), quiet, NOW + DAY + 9 * HOUR)).toEqual({ at: NOW + DAY + 9 * HOUR });
  });

  it("follows the bot's own number and spaces, the last space for the questions after it", () => {
    const own = { ...usual, max: 4, days: [2, 5] };
    expect(nextAsk(demand({}), own, NOW)).toEqual({ at: NOW + 2 * DAY });
    expect(nextAsk(demand({ asked: 3 }), own, NOW)).toEqual({ at: NOW + 5 * DAY });
    expect(nextAsk(demand({ asked: 4 }), own, NOW + 5 * DAY)).toBe("stop");
  });

  it("is none when the bot is set to ask nothing again", () => {
    expect(nextAsk(demand({}), { ...usual, max: 0, days: [] }, NOW)).toBe("stop");
  });

  it("starts over after a word of the person, a day from that word", () => {
    expect(nextAsk(demand({ asked: 0, askedAt: NOW }), { ...usual, max: 1, days: [1] }, NOW + DAY)).toEqual({ at: NOW + DAY });
  });
});
