import { describe, expect, it } from "vitest";

import { CAPABILITIES, CAPABILITY_IDS } from "./capabilities.ts";

describe("the capability catalog", () => {
  it("has the fourteen of every engine and the three of Claude", () => {
    expect(CAPABILITY_IDS).toEqual(["memory", "data", "pages", "automations", "teamwork", "conversations", "skill-authoring", "setup",
      "credentials", "cards", "images", "voice", "email", "research", "files", "web", "subagents"]);
    expect(CAPABILITY_IDS.filter((id) => CAPABILITIES[id].natives?.length)).toEqual(["files", "web", "subagents"]);
  });

  it("names every one, and warns only about capabilities that exist", () => {
    for (const id of CAPABILITY_IDS) {
      expect(CAPABILITIES[id].label, id).toMatch(/^[A-Z]/);
      for (const other of CAPABILITIES[id].weakens ?? []) expect(CAPABILITY_IDS, `${id} weakens ${other}`).toContain(other);
      expect(CAPABILITIES[id].weakens ?? [], id).not.toContain(id);
    }
  });
});
