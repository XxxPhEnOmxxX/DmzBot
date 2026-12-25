// The people a room line tags with @<group name> are that group's, as a department's are (D6, 2026-12-13-11).
import { describe, expect, it } from "vitest";

import { withGroupPeople } from "./group-mention-people.ts";

const unit = (name: string, archived = false) => ({ name, archived });
const identity = {
  org: { read: () => ({
    units: new Map([["u1", unit("Front desk")], ["u2", unit("Sales")], ["u3", unit("Old", true)]]),
    people: new Map([["u1", new Map([["p1", "member"], ["p2", "responsible"]])], ["u2", new Map([["p1", "member"]])], ["u3", new Map([["p1", "member"]])]]),
  }) },
  people: { everyone: () => [{ id: "p1", email: "ana@acme.test", state: "active" }, { id: "p2", email: "gone@acme.test", state: "disabled" }] },
};

describe("the people of each tag", () => {
  it("adds each group's active people beside the departments'", () => {
    expect(withGroupPeople({ Sales: [{ email: "bo@acme.test" }] }, identity)).toEqual({
      Sales: [{ email: "bo@acme.test" }, { email: "ana@acme.test" }],
      "Front desk": [{ email: "ana@acme.test" }],
    });
  });
});
