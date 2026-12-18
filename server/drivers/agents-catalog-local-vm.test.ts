import { describe, expect, it } from "vitest";

import { availableTools, type CatalogProfile } from "./agents-catalog.ts";

const PROFILE: CatalogProfile = {
  skillAuthoring: false, sharedComputers: false, voiceNotes: false, chief: false, botId: "bot-scout",
};

describe("the VPS desktop's command tool", () => {
  it("are not listed on a server with no VPS desktop", () => {
    expect(availableTools({ ...PROFILE, localVm: false }).map((tool) => tool.name)).not.toContain("vm_exec");
  });

  it("are listed when it can", () => {
    expect(availableTools({ ...PROFILE, localVm: true }).map((tool) => tool.name)).toContain("vm_exec");
  });

  it("are listed when the server does not say", () => {
    expect(availableTools(PROFILE).map((tool) => tool.name)).toContain("vm_exec");
  });

  it("are not offered as a place to pick, and neither is the person's own desktop", () => {
    const tool = availableTools({ ...PROFILE, computerSelection: true }).find((candidate) => candidate.name === "select_computer");
    const surfaces = (tool?.inputSchema as { properties?: { surface?: { enum?: string[] } } } | undefined)?.properties?.surface?.enum ?? [];
    expect(surfaces).toEqual(["auto", "cloud", "browser"]);
  });
});
