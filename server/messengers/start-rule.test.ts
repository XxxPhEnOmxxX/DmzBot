import { describe, expect, it } from "vitest";

import { MESSENGER_PERMISSIONS, NO_STARTS, ORDER_ONLY, startRuleSchema, type MessengerPermission, type StartRule } from "../../shared/messengers.ts";
import { permits, ruleOf, starts, widens, type StartOrigin } from "./start-rule.ts";

const ALL: StartRule = { ways: ["order", "automation", "own"], orders: "users", perDay: 20 };
const link = (permissions: MessengerPermission[], start: StartRule | null) => ({ permissions, start });

describe("the rule of a link", () => {
  it("is nothing without a permission to start, whatever is kept, and an order alone when none was given", () => {
    expect(MESSENGER_PERMISSIONS.filter((one) => starts([one]))).toEqual(["start-user", "write-contact"]);
    expect(ruleOf(link(["reply-direct", "groups"], ALL))).toEqual(NO_STARTS);
    for (const one of ["start-user", "write-contact"] as const) {
      expect(ruleOf(link([one], null))).toEqual(ORDER_ONLY);
      expect(ruleOf(link([one], ALL))).toEqual(ALL);
    }
    expect([ORDER_ONLY.ways, NO_STARTS.ways]).toEqual([["order"], []]);
  });

  it("is taken whole, with ways there are and a limit there can be", () => {
    expect(startRuleSchema.safeParse(ALL).success).toBe(true);
    for (const wrong of [{}, { ...ALL, ways: ["anyone"] }, { ...ALL, orders: "all" }, { ...ALL, perDay: 0 }, { ...ALL, perDay: 1.5 }, { ...ALL, perDay: 1_001 }, { ...ALL, more: 1 }]) expect(startRuleSchema.safeParse(wrong).success, JSON.stringify(wrong)).toBe(false);
  });

  it.each([
    ["another way", { ways: ["order", "own"] }, true], ["fewer ways", { ways: [] }, false], ["a higher limit", { perDay: 21 }, true], ["a lower limit", { perDay: 19 }, false],
    ["orders of keepers alone", { orders: "keepers" }, false], ["a way for another", { ways: ["own"] }, true], ["the same", {}, false],
  ] as const)("with %s is wider: %#", (_name, change, wider) => {
    expect(widens(ORDER_ONLY, { ...ORDER_ONLY, ...change } as StartRule)).toBe(wider);
  });

  it("is wider when whoever uses the bot may order, and not by that alone when nobody may", () => {
    expect(widens({ ...ORDER_ONLY, orders: "keepers" }, ORDER_ONLY)).toBe(true);
    expect(widens({ ways: ["own"], orders: "keepers", perDay: 20 }, { ways: ["own"], orders: "users", perDay: 20 })).toBe(false);
    expect(widens(ALL, { ...NO_STARTS, perDay: 900 }), "nothing starts").toBe(false);
  });
});

describe("a start", () => {
  const order: StartOrigin = { way: "order", person: "p" }, automation: StartOrigin = { way: "automation", person: "p", automation: "r" }, own: StartOrigin = { way: "own", demand: "d" };
  it("is permitted by its way alone", () => {
    for (const [origin, way] of [[order, "order"], [automation, "automation"], [own, "own"]] as const) {
      expect(permits({ ...ALL, ways: [way] }, origin, () => false)).toBe(true);
      expect(permits({ ...ALL, ways: ALL.ways.filter((one) => one !== way) }, origin, () => true)).toBe(false);
    }
  });

  it("on the order of a person asks, where the rule says so, whether they keep the bot", () => {
    const kept: StartRule = { ...ALL, orders: "keepers" };
    expect([permits(kept, order, (person) => person === "p"), permits(kept, order, () => false), permits(kept, automation, () => false), permits(kept, own, () => false)]).toEqual([true, false, true, true]);
  });

  it("of an origin nobody knows is not permitted", () => {
    expect(permits(ALL, null, () => true)).toBe(false);
  });
});
