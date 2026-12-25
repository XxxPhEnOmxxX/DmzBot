// A group's defaults in the New bot draft (2026-12-13-11 F6a3): they fill what the person has not changed.
import { describe, expect, it } from "vitest";

import { BotCreationDraft } from "./bot-creation-draft";

const start = { profile: { name: "", soul: "Workspace.", approvalMode: "ask" as const, modelSelection: { instanceId: "claudeAgent", model: "sonnet" } }, memory: {}, skills: [], routines: [] };
const group = { soul: "Store.", approvalMode: "auto" as const, modelSelection: { instanceId: "claudeAgent", model: "opus" } };
const profileOf = (draft: BotCreationDraft) => draft.export().profile;

describe("applyGroupDefaults", () => {
  it("fills the untouched fields, keeps what the person wrote, and gives the workspace's back with no group", () => {
    const draft = new BotCreationDraft(start, () => {});
    draft.patch({ soul: "Mine." });
    draft.applyGroupDefaults(group);
    expect(profileOf(draft)).toMatchObject({ soul: "Mine.", approvalMode: "auto", modelSelection: group.modelSelection });
    draft.applyGroupDefaults({ soul: "Other." });
    expect(profileOf(draft)).toMatchObject({ soul: "Mine.", approvalMode: "ask", modelSelection: start.profile.modelSelection });
    draft.applyGroupDefaults({});
    expect(profileOf(draft)).toMatchObject({ soul: "Mine.", approvalMode: "ask", modelSelection: start.profile.modelSelection });
  });

  it("replaces one group's defaults with the next one's", () => {
    const draft = new BotCreationDraft(start, () => {});
    draft.applyGroupDefaults(group);
    draft.applyGroupDefaults({ soul: "Other." });
    expect(profileOf(draft)).toMatchObject({ soul: "Other.", approvalMode: "ask" });
  });
});
