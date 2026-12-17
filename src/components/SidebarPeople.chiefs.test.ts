// Which of a person's Chiefs of Staff is their inbox: they may have one for each department (2026-12-17-14).
import { describe, expect, it } from "vitest";

import { inboxBotOf } from "./SidebarPeople";

const ANA = "p_anaanaanaanaanaanaanaa", BIA = "p_biabiabiabiabiabiabiab";
const bot = (id: string, section: string) => ({ id, name: id, section, createdBy: ANA, chiefOfStaff: true });

describe("a person's Chiefs of Staff", () => {
  it("make the one with no department their inbox, wherever it stands in the list", () => {
    const bots = [bot("sales", "Sales"), bot("general", "")] as unknown as Parameters<typeof inboxBotOf>[0];
    expect(inboxBotOf(bots, ANA)?.id).toBe("general");
    expect(inboxBotOf(bots.slice(0, 1), ANA)?.id).toBe("sales");
    expect(inboxBotOf(bots, BIA)).toBeUndefined();
  });
});
