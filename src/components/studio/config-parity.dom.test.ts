// Parity of the configuration (2026-12-27-87, T15): where each line of the matrix of what a bot has is proven on the
// screen, by the profile, and what stays in Settings → Groups. The window and the panel go away only while this passes.
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { CONFIG_MATRIX } from "@/testing/bot-config-matrix";
import { SETTINGS_PAGES } from "@/components/settings/settings-index";

const read = (path: string) => readFileSync(`src/${path}`, "utf8");

/** The screen tests that walk the matrix or name a line of it. */
const PROVEN_BY = ["components/studio/card/BotCard.dom.test.ts", "components/studio/nodes/MemoryNode.dom.test.ts", "components/studio/nodes/LinksNode.dom.test.ts", "components/studio/nodes/RoutinesNode.dom.test.ts",
  "components/studio/nodes/FoldersNode.dom.test.ts", "components/studio/nodes/ToolsNode.dom.test.ts", "components/studio/nodes/SkillsNode.dom.test.ts"];

/** Lines no screen test walks by profile, and why. The routes say who sees and changes each of them
 * (server/identity/bot-config-parity.e2e.test.ts); the screen draws what it is sent and what `can` says. */
const SENT_OR_CAN: Readonly<Record<string, string>> = {
  "skills.list": "the screen draws an item and its menu from what the reading sends and its `can`",
  "skills.switch": "the screen draws an item and its menu from what the reading sends and its `can`",
  "skills.restore": "the screen draws an item and its menu from what the reading sends and its `can`",
  "skills.group-out": "the screen draws an item and its menu from what the reading sends and its `can`",
  "skills.review": "the screen draws an item and its menu from what the reading sends and its `can`",
  "skills.text": "the screen draws an item and its menu from what the reading sends and its `can`",
  "skills.every-bot": "the screen draws an item and its menu from what the reading sends and its `can`",
  "skills.add": "the screen draws an item and its menu from what the reading sends and its `can`",
  "skills.command": "the screen draws an item and its menu from what the reading sends and its `can`",
  "skills.workflows": "the screen draws an item and its menu from what the reading sends and its `can`",
  "skills.native": "the screen draws an item and its menu from what the reading sends and its `can`",
  "access.apps": "the screen draws an item and its menu from what the reading sends and its `can`",
  "access.app-level": "the screen draws an item and its menu from what the reading sends and its `can`",
  "access.app-tools": "the screen draws an item and its menu from what the reading sends and its `can`",
  "access.mcp": "the screen draws an item and its menu from what the reading sends and its `can`",
  "access.tool-budget": "the screen draws an item and its menu from what the reading sends and its `can`",
  "access.web-research": "the screen draws an item and its menu from what the reading sends and its `can`",
  "memory.read": "the node of the memory reads and writes by what the reading sends",
  "memory.edit": "the node of the memory reads and writes by what the reading sends",
  "memory.lending": "no screen: the route is not mounted on this server",
  "permissions.conversation": "of the conversation, not of the bot's configuration",
  "panel.in-chat": "of the conversation, not of the bot's configuration",
  "panel.advanced": "gone by design: the card is the same in both modes",
  "identity.random-names": "of the creation of a bot (2026-12-27-89)",
  "overview.facts": "the card itself, drawn from the overview the server sends",
  "overview.setup": "the card itself, drawn from the overview the server sends",
  "identity.package": "drawn from what the bot is sent with",
  "panel.try-asking": "drawn from what the bot is sent with",
};

it("has each line of the matrix proven on the screen or declared here", () => {
  const tests = PROVEN_BY.map(read).join("\n");
  const missing = CONFIG_MATRIX.map(({ id }) => id).filter((id) => !tests.includes(`"${id}"`) && !(id in SENT_OR_CAN));
  expect(missing).toEqual([]);
  expect(Object.keys(SENT_OR_CAN).filter((id) => tests.includes(`"${id}"`) || !CONFIG_MATRIX.some((one) => one.id === id)), "declared and proven, or not a line").toEqual([]);
});

/** What the group's node leaves to the settings page (T15 does not list it, T16 does not remove the page). */
const STAYS_IN_GROUPS = ["GroupAssembly", "GroupPause", "GroupMemory", "GroupComputer", "GroupSkills", "GroupTemplate", "GroupBotSettings", "GroupLinks", "GroupResources", "GroupBots"];

it("keeps in Settings → Groups what the group's node does not have", () => {
  const page = read("identity/GroupsPage.tsx");
  expect(STAYS_IN_GROUPS.filter((name) => !page.includes(`<${name} `))).toEqual([]);
  expect(page).toContain("archiveUnit(");
  expect(SETTINGS_PAGES.some(({ id }) => id === "groups")).toBe(true);
  expect(read("components/settings/pages/GroupsSettingsPage.tsx")).toContain("<GroupsPage />");
});
