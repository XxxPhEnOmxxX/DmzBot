import { describe, expect, it, vi } from "vitest";

import { openBotSettings } from "./panel-link";

describe("named links into a bot's settings", () => {
  it("asks for a place of the configuration, with or without a bot", () => {
    const dispatch = vi.fn();
    openBotSettings(dispatch, "usage");
    openBotSettings(dispatch, "access", { botId: "atlas", page: "apps" });
    expect(dispatch.mock.calls).toEqual([
      [{ type: "configure", section: "usage" }],
      [{ type: "configure", section: "access", botId: "atlas", page: "apps" }],
    ]);
    expect(Object.keys(dispatch.mock.calls[0]![0])).not.toContain("botId");
  });
});
