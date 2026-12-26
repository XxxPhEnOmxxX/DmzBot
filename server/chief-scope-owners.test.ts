// One person has a Chief of Staff for each department, apart from other people's (2026-12-17-14).
import { describe, expect, it } from "vitest";

import { chiefScope } from "../shared/bot-owner.ts";

const ANA = "p_anaanaanaanaanaanaanaa", BIA = "p_biabiabiabiabiabiabiab";
const bot = (id: string, section: string, createdBy = ANA, chiefOfStaff = true) => ({ id, name: id, section, createdBy, chiefOfStaff });

describe("a person's Chiefs of Staff", () => {
  it("are one for each department, each person's apart", () => {
    expect(chiefScope(bot("a", "Sales"))).not.toBe(chiefScope(bot("b", "Support")));
    expect(chiefScope(bot("a", "Sales"))).not.toBe(chiefScope(bot("b", "Sales", BIA)));
    expect(chiefScope(bot("a", " Sales "))).toBe(chiefScope(bot("b", "Sales")));
  });

});
