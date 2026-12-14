import { describe, expect, it } from "vitest";

import { identityActorLabel } from "./decision-actor.ts";

const session = { id: "s1", userId: "p1", identityPerson: true, email: "ana.lima@acme.test", label: "ana.lima@acme.test" };

describe("the label a person's session carries into the Activity", () => {
  it("is the directory's name", () => {
    expect(identityActorLabel(session, () => "Ana Lima")).toBe("Ana Lima");
  });

  it("never falls back to the address when the directory does not know the person", () => {
    expect(identityActorLabel(session, () => null)).toBe("Ana Lima");
    expect(identityActorLabel({ ...session, email: undefined }, () => null)).toBe("Ana Lima");
    expect(identityActorLabel({ ...session, email: undefined, label: "Ana" }, () => null)).toBe("Ana");
  });
});
