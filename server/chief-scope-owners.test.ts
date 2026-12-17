// Which of one person's Chiefs of Staff answers where bots have owners: they have one for each department (2026-12-17-14).
import { describe, expect, it } from "vitest";

import { chiefScope } from "../shared/bot-owner.ts";
import { chiefForBot } from "./incidents.ts";

const ANA = "p_anaanaanaanaanaanaanaa", BIA = "p_biabiabiabiabiabiabiab";
const bot = (id: string, section: string, createdBy = ANA, chiefOfStaff = true) => ({ id, name: id, section, createdBy, chiefOfStaff });

describe("a person's Chiefs of Staff", () => {
  it("are one for each department, each person's apart", () => {
    expect(chiefScope(bot("a", "Sales"))).not.toBe(chiefScope(bot("b", "Support")));
    expect(chiefScope(bot("a", "Sales"))).not.toBe(chiefScope(bot("b", "Sales", BIA)));
    expect(chiefScope(bot("a", " Sales "))).toBe(chiefScope(bot("b", "Sales")));
  });

  it("send a bot's problem to the one of its department, else the one with none, else any of theirs", () => {
    const sales = bot("sales", "Sales"), support = bot("support", "Support"), general = bot("general", "");
    const clerk = bot("clerk", "Support", ANA, false);
    expect(chiefForBot([sales, general, support, clerk], clerk)?.id).toBe("support");
    expect(chiefForBot([sales, general, clerk], clerk)?.id).toBe("general");
    expect(chiefForBot([sales, clerk], clerk)?.id).toBe("sales");
    expect(chiefForBot([bot("bias", "Support", BIA), clerk], clerk)).toBeNull();
  });
});
