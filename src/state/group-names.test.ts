import { afterEach, describe, expect, it } from "vitest";

import { groupNameOf, setGroupNames } from "./group-names";
import { departmentChoices } from "@/lib/mentions";
import { roomRouteForComposer } from "@/lib/group-routing";

const members = [{ id: "ana", name: "Ana", unitId: "u1" }, { id: "bia", name: "Bia" }];

describe("group tags on screen (D6)", () => {
  afterEach(() => setGroupNames([]));

  it("offers and routes a group by its name once the groups are read", () => {
    expect(departmentChoices(members)).toEqual([]);
    setGroupNames([{ id: "u1", name: "Front desk" }]);
    expect(groupNameOf(members[0]!)).toBe("Front desk");
    expect(departmentChoices(members).map((choice) => choice.name)).toEqual(["General", "Front desk"]);
    expect(roomRouteForComposer("@Front desk", members, { defaultResponder: { kind: "mentions" } }).responders).toEqual([members[0]]);
  });
});
