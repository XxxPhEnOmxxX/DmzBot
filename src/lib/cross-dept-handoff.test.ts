import { describe, expect, it } from "vitest";
import { crossDepartmentEdge } from "./cross-dept-handoff";
import type { Bot } from "@/state/store";

const makeBot = (overrides: Partial<Bot> & { id: string; name: string }): Bot => ({
  threadId: `${overrides.id}-main`,
  messages: [],
  busy: false,
  ...overrides,
} as Bot);

describe("cross-dept-handoff", () => {
  const engBot = makeBot({ id: "b-eng", name: "Eng Chief", section: "Engineering" });
  const engBot2 = makeBot({ id: "b-eng-2", name: "QA Bot", section: "Engineering" });
  const designBot = makeBot({ id: "b-des", name: "Design Chief", section: "Design" });
  const generalBot = makeBot({ id: "b-gen", name: "Helper" });
  const bots = [engBot, engBot2, designBot, generalBot];
  const byId = new Map(bots.map((bot) => [bot.id, bot]));

  it("identifies only live edges crossing two distinct named departments", () => {
    expect(crossDepartmentEdge({ sourceBotId: "b-eng", targetBotId: "b-des", state: "running" }, byId)).toEqual({
      from: "Engineering",
      to: "Design",
      state: "running",
    });
    expect(crossDepartmentEdge({ sourceBotId: "b-eng", targetBotId: "b-eng-2", state: "running" }, byId)).toBeNull();
    expect(crossDepartmentEdge({ sourceBotId: "b-eng", targetBotId: "b-des", state: "connected" }, byId)).toBeNull();
    expect(crossDepartmentEdge({ sourceBotId: "b-eng", targetBotId: "b-gen", state: "running" }, byId)).toBeNull();
  });

});
