// A group's responsible sees and edits that bot's settings, and reads nothing more for it (2026-12-13-11 F3).
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { memberBot, VisibleSet, type Viewer } from "./bot-visibility.ts";
import { readBotResponsibilityWith } from "./bot-responsibility.ts";

const bots = [
  { id: "branch", section: "", threadId: "t-branch", visibility: ["someone@example.test"], unitId: "u1" },
  { id: "outside", section: "", threadId: "t-outside", visibility: ["someone@example.test"] },
];
const GINA: Viewer = { kind: "member", email: "gina@example.test", person: "p_gina" };
const set = () => new VisibleSet(bots, [], GINA, (threadId) => ({ bot: threadId.slice(2) }), { person: "p_gina", of: () => undefined });

beforeEach(() => readBotResponsibilityWith((id) => bots.find((bot) => bot.id === id), (person, unit) => person === "p_gina" && unit === "u1"));
afterEach(() => readBotResponsibilityWith(() => undefined, () => false));

describe("a bot of the responsible's group", () => {
  it("is seen and edited, with none of its conversations", () => {
    const visible = set();
    expect([visible.bot("branch"), visible.level("branch")]).toEqual([true, "edit"]);
    expect([visible.reads("branch"), visible.thread("t-branch")]).toEqual([false, false]);
    expect([visible.bot("outside"), visible.level("outside")]).toEqual([false, "none"]);
  });

  it("stays a member's copy: no audience list and no server alias", () => {
    const copy = memberBot({ id: "branch", visibility: ["someone@example.test"], vpsAlias: "box", threadId: "t-branch" }, set());
    expect(copy).toMatchObject({ yourAccess: "edit", yourManage: true });
    expect(copy).not.toHaveProperty("visibility");
    expect(copy).not.toHaveProperty("vpsAlias");
  });

  it("follows the structure at once, with the same view", () => {
    const visible = set();
    expect(visible.level("branch")).toBe("edit");
    readBotResponsibilityWith((id) => bots.find((bot) => bot.id === id), () => false);
    expect([visible.bot("branch"), visible.level("branch")]).toEqual([false, "none"]);
  });
});

describe("the mark of who manages the bot", () => {
  it("is on the responsible's copy alone: not on another member's, nor for a bot outside the group", () => {
    expect(memberBot({ id: "outside", threadId: "t-outside" }, set())).not.toHaveProperty("yourManage");
    const other = new VisibleSet([{ ...bots[0]!, visibility: "everyone" }], [], { kind: "member", email: "bob@example.test", person: "p_bob" }, undefined, { person: "p_bob", of: () => undefined });
    expect(memberBot({ id: "branch", threadId: "t-branch" }, other)).not.toHaveProperty("yourManage");
  });
});

describe("the group of a bot, on the copy of who reads the groups", () => {
  const screen = (viewer: Viewer) => new VisibleSet(bots.map((bot) => ({ ...bot, visibility: "everyone" })), [], viewer, undefined, { person: "p_gina", of: () => undefined });
  const SIGNED_IN: Viewer = { ...GINA, org: true };

  it("rides a signed-in person's copy of a bot they see, and no other", () => {
    expect(memberBot({ id: "branch", threadId: "t-branch" }, screen(SIGNED_IN))).toMatchObject({ unitId: "u1" });
    // A script's token reads no groups (GET /api/org), so its copy names none.
    expect(memberBot({ id: "branch", threadId: "t-branch" }, screen(GINA))).not.toHaveProperty("unitId");
    expect(memberBot({ id: "outside", threadId: "t-outside" }, screen(SIGNED_IN))).not.toHaveProperty("unitId");
  });
});
