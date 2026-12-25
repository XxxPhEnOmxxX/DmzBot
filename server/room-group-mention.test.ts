// @<group name> in a room reaches the bots of that group (D6, 2026-12-13-11), as @<department name> does.
import { afterAll, describe, expect, it } from "vitest";

import { roomResponders } from "./store.ts";
import { configureUnitAccess } from "./unit-access.ts";

const unit = (name: string, archived = false) => ({ parentId: null, defaultLevel: "chat" as const, archived, name });

describe("a room line that tags a group", () => {
  configureUnitAccess({ read: () => ({ units: new Map([["u1", unit("Front desk")], ["u2", unit("Old", true)]]), people: new Map() }), active: () => new Set() });
  afterAll(() => configureUnitAccess(null));
  const members = [{ id: "ana", name: "Ana", unitId: "u1" }, { id: "bia", name: "Bia", unitId: "u2" }, { id: "caio", name: "Caio" }];
  const answers = (text: string) => roomResponders(text, members, { kind: "mentions" }).map((one) => one.id);

  it("reaches that group's bots and nobody else", () => {
    expect(answers("@Front desk, status")).toEqual(["ana"]);
  });

  it("does not tag an archived group", () => {
    expect(answers("@Old status")).toEqual([]);
  });
});
