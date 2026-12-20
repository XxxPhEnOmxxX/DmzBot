import { describe, expect, it, vi } from "vitest";

import { createPersonPreference } from "./person-preference.ts";

type Turn = { threadId: string; generation: string };
const ADA = "p_ada0000000000000000000";
const scout = { id: "scout", name: "Scout" };

function make(requester: string | null) {
  const learn = vi.fn((_from: { botId: string; botName: string }, _texts: readonly string[]) => 1);
  const preference = createPersonPreference<Turn>({
    aboutMe: { learn }, requester: () => requester,
    personName: (person) => (person === ADA ? "Ada" : undefined),
  });
  return { preference, learn };
}

describe("whose About me a preference goes to", () => {
  it("goes to the person the turn acts for, through their own layer of the bot", () => {
    const { preference, learn } = make(ADA);
    const target = preference.target({ threadId: "t1", generation: "g1" }, scout)!;
    expect(target.person).toBe("Ada");
    expect(target.save("Reminders go to the task app")).toBe(1);
    expect(learn).toHaveBeenCalledWith({ botId: `scout--member-${ADA}`, botName: "Scout" }, ["Reminders go to the task app"]);
  });

  it("goes to no one when no one person's own words began the work", () => {
    expect(make(null).preference.target({ threadId: "t1", generation: "g1" }, scout)).toBeNull();
  });
});
