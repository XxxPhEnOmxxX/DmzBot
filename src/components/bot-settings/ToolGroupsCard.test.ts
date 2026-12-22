import { describe, expect, it } from "vitest";

import type { ToolGroup } from "../../../shared/tool-groups";
import { shownToolGroups, toolsOffAfter } from "./ToolGroupsCard";

describe("the Tools card", () => {
  it("shows the groups this workspace has, and a group a bot has off even where the workspace lost it", () => {
    expect(shownToolGroups(["pages", "data"], [])).toEqual(["data", "pages"]);
    expect(shownToolGroups(["pages"], ["email"])).toEqual(["pages", "email"]);
    expect(shownToolGroups(["pages"], ["automations"]), "no row until the card of capabilities").toEqual(["pages"]);
    expect(shownToolGroups(undefined, undefined)).toEqual([]);
  });

  it("switches one group, keeps what it has no row for and drops a saved name the server refuses", () => {
    const saved = ["meetings", "automations", "data"] as ToolGroup[];
    expect(toolsOffAfter(saved, "pages")).toEqual(["automations", "data", "pages"]);
    expect(toolsOffAfter(saved, "data")).toEqual(["automations"]);
    expect(shownToolGroups(["pages"], saved)).toEqual(["data", "pages"]);
  });
});
