import { describe, expect, it } from "vitest";

import { CAPABILITIES, CAPABILITY_IDS } from "./capabilities.ts";

describe("the capability catalog", () => {
  it("has the fourteen of every engine and the three of Claude", () => {
    expect(CAPABILITY_IDS).toEqual(["memory", "data", "pages", "automations", "teamwork", "conversations", "skill-authoring", "setup",
      "credentials", "cards", "images", "voice", "email", "research", "files", "web", "subagents"]);
    expect(CAPABILITY_IDS.filter((id) => CAPABILITIES[id].natives?.length)).toEqual(["files", "web", "subagents"]);
  });

  it("leaves out Claude's whole family of file tools: without Read alone, Claude Code offers Glob and Grep in its place", () => {
    expect(CAPABILITIES.files.natives).toEqual(["Bash", "Read", "Edit", "Write", "Glob", "Grep", "NotebookEdit", "Monitor", "EnterWorktree", "ExitWorktree", "TaskStop"]);
    expect(CAPABILITIES.subagents.natives).toEqual(["Agent", "SendMessage"]);
    expect(CAPABILITY_IDS.flatMap((id) => CAPABILITIES[id].natives ?? []), "the loader of every other tool stays").not.toContain("ToolSearch");
  });

  it("names every one, and warns only about capabilities that exist", () => {
    for (const id of CAPABILITY_IDS) {
      expect(CAPABILITIES[id].label, id).toMatch(/^[A-Z]/);
      for (const other of CAPABILITIES[id].weakens ?? []) expect(CAPABILITY_IDS, `${id} weakens ${other}`).toContain(other);
      expect(CAPABILITIES[id].weakens ?? [], id).not.toContain(id);
    }
  });
});
