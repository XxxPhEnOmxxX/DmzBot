import { describe, expect, it } from "vitest";

import type { Permission } from "../../shared/identity/permissions.ts";
import { personKeyOf } from "../person-key.ts";
import { createApprovalFloor } from "./approval-floor.ts";

const ADMIN = personKeyOf("admin"), MEMBER = personKeyOf("member"), OTHER = personKeyOf("other");

function world({ askers = [] as string[], owner = null as string | null, trusted = [ADMIN], live = true } = {}) {
  const held = new Set(trusted);
  const floor = createApprovalFloor({
    generationOf: () => (live ? "g1" : undefined),
    askersOf: (threadId, generation) => (threadId === "t" && generation === "g1" ? askers : []),
    ownerOf: () => owner,
    permissionsOf: (key) => (key === "p_gone" ? null : new Set<Permission>(held.has(key) ? ["bots.trust"] : ["bots.manage"])),
  });
  return { holds: () => floor.holds("bot", "t"), cap: () => floor.cap("bot", "t", "full"), next: (person: string | null) => floor.capFor("bot", person, "full"), held };
}

describe("the floor of a person without bots.trust", () => {
  it("holds a turn such a person asked for, and not one an Admin asked for", () => {
    expect(world({ askers: [MEMBER] }).holds()).toBe(true);
    expect(world({ askers: [ADMIN] }).holds()).toBe(false);
  });

  it("leaves a turn no person asked for, whoever owns the bot: an automation follows its mandate", () => {
    expect(world({ askers: [], owner: MEMBER }).holds()).toBe(false);
  });

  it("holds when any of the people whose lines were joined lacks it", () => {
    expect(world({ askers: [ADMIN, MEMBER] }).holds()).toBe(true);
  });

  it("holds for a bot whose person owner lacks it or is gone, and asks nothing of a bot nobody owns", () => {
    expect(world({ askers: [ADMIN], owner: OTHER }).holds()).toBe(true);
    expect(world({ askers: [ADMIN], owner: "p_gone" }).holds()).toBe(true);
    expect(world({ askers: [ADMIN], owner: null }).holds()).toBe(false);
  });

  it("reads the permission on every call", () => {
    const w = world({ askers: [MEMBER] });
    w.held.add(MEMBER);
    expect(w.holds()).toBe(false);
    w.held.delete(MEMBER);
    expect(w.holds()).toBe(true);
  });

  it("turns the level of a held turn into ask, and keeps any other", () => {
    expect(world({ askers: [MEMBER] }).cap()).toBe("ask");
    expect(world({ askers: [ADMIN] }).cap()).toBe("full");
  });

  it("gives a conversation with no turn running the level its own person's next turn will run at", () => {
    expect(world({ live: false }).next(MEMBER)).toBe("ask");
    expect(world({ live: false }).next(ADMIN)).toBe("full");
    expect(world({ live: false, owner: OTHER }).next(ADMIN)).toBe("ask");
    expect(world({ live: false, owner: MEMBER }).next(null), "nobody's own conversation").toBe("full");
  });

  it("holds nothing in a conversation with no turn running", () => {
    expect(world({ askers: [MEMBER], live: false }).holds()).toBe(false);
  });
});
