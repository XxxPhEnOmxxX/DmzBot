// Every door into a bot's configuration and where each one lands (2026-12-27-87, T13): a caller that appears, goes or
// changes what it asks for has to be read here.
import { globSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { configTarget, type ConfigTarget } from "@/lib/studio/config/targets";
import type { BotSettingsSection } from "@/state/store";
import type { PageId } from "./panel-link";

type Lands = readonly [section: BotSettingsSection, page: PageId | undefined, target: ConfigTarget];
const card = (row?: string, modal?: string): ConfigTarget => ({ open: "card", ...(row && { row }), ...(modal && { modal }) });
const OVERVIEW: Lands = ["overview", undefined, card()], MODEL: Lands = ["model", undefined, card("model")], MEMORY: Lands = ["memory", undefined, { open: "memory" }];
const THREADS: Lands = ["overview", "threads", card("threads", "threads")], MCP: Lands = ["access", "mcp", { open: "tools" }];
const CHAT = "openBotSettings(dispatch, memoryAlert ? \"memory\" : \"overview\")";

/** File, the call as written, and where each thing it can ask lands. */
const DOORS: readonly (readonly [file: string, call: string, lands: readonly Lands[]])[] = [
  ["lib/place-view.ts", "openBotSettings(dispatch, \"model\", { botId: target.botId })", [MODEL]],
  ["lib/place-view.ts", "openBotSettings(dispatch, \"access\", { botId: target.botId, page: \"tools\" })", [["access", "tools", card("capabilities", "capabilities")]]],
  ["lib/place-view.ts", "openBotSettings(dispatch, \"routines\", { botId: target.botId })", [["routines", undefined, { open: "routines" }]]],
  ["components/ChatMoreMenu.tsx", "openBotSettings(dispatch, \"overview\")", [OVERVIEW]],
  ["components/ChatMoreMenu.tsx", "openBotSettings(dispatch, \"model\")", [MODEL]],
  ["components/ChatMoreMenu.tsx", "openBotSettings(dispatch, \"usage\")", [["usage", undefined, card("usage")]]],
  ...[0, 1, 2, 3].map(() => ["components/ChatView.tsx", CHAT, [MEMORY, OVERVIEW]] as const),
  ["components/ChatView.tsx", "openBotSettings(dispatch, \"memory\")", [MEMORY]],
  ["components/ComputerFilesPane.tsx", "openBotSettings(dispatch, \"access\", { page: \"folder\" })", [["access", "folder", { open: "folders" }]]],
  ["components/ComputerPanel.tsx", "openBotSettings(dispatch, where, { botId: bot.id, page: toSettings.page })", [OVERVIEW, ["access", undefined, card("where")], ["access", "connections", card("connections")]]],
  ["components/EngineUsage.tsx", "openBotSettings(dispatch, \"model\")", [MODEL]],
  ["components/FirstReplyRescueRow.tsx", "openBotSettings(dispatch, \"model\", { botId: rescue.botId })", [MODEL]],
  ["components/HeaderThreadTabs.tsx", "openBotSettings(dispatch, \"overview\")", [OVERVIEW]],
  ...[0, 1].map(() => ["components/McpServersPanel.tsx", "openBotSettings(dispatch, \"access\", { botId: bot.id, page: \"mcp\" })", [MCP]] as const),
  ["components/PluginsPanel.tsx", "openBotSettings(dispatch, \"access\", { botId, page: \"apps\" })", [["access", "apps", { open: "tools" }]]],
  ...[0, 1].map(() => ["components/SidebarBotMenu.tsx", "openBotSettings(dispatch, \"overview\", { botId: bot.id })", [OVERVIEW]] as const),
  ["components/SidebarBotMenu.tsx", "openBotSettings(dispatch, \"history\", { botId: bot.id, page: \"threads\" })", [["history", "threads", card("threads", "threads")]]],
  ["components/SidebarGroups.tsx", "openBotSettings(dispatch, \"identity\", { botId })", [["identity", undefined, card("name")]]],
  ["components/SidebarThreadLabels.tsx", "openBotSettings(dispatch, \"overview\", { botId: bot.id, page: \"threads\" })", [THREADS]],
  ["components/SidebarThreadRow.tsx", "openBotSettings(dispatch, \"memory\", { botId })", [MEMORY]],
  ["components/VoiceSetupDialog.tsx", "openBotSettings(dispatch, \"voice\", { botId: bot.id })", [["voice", undefined, card("voice")]]],
  ["components/studio/AssemblyNote.tsx", "openBotSettings(dispatch, \"overview\", { botId: id })", [OVERVIEW]],
  ["components/studio/LinkPreview.tsx", "openBotSettings(dispatch, \"access\", { botId: bot, page: \"connections\" })", [["access", "connections", card("connections")]]],
  ["components/studio/StudioPage.tsx", "openBotSettings(dispatch, \"overview\", { botId: parseNodeId(id)!.id })", [OVERVIEW]],
  ["components/studio/UnitMenu.tsx", "openBotSettings(dispatch, section, { botId: bot.id })", [OVERVIEW, MODEL]],
];

/** Each call of the file as written, up to the parenthesis that closes it. */
function calls(source: string): string[] {
  return [...source.matchAll(/(?<!function )openBotSettings\(dispatch/g)].map(({ index }) => {
    let at = index + "openBotSettings".length, open = 0;
    do { if (source[at] === "(") open += 1; else if (source[at] === ")") open -= 1; at += 1; } while (open);
    return source.slice(index, at);
  });
}

describe("the doors into a bot's configuration", () => {
  it("are these and no other", () => {
    const found = globSync("src/**/*.{ts,tsx}").filter((file) => !/\.test\.tsx?$/.test(file))
      .flatMap((file) => calls(readFileSync(file, "utf8")).map((call) => `${file.replaceAll("\\", "/").slice(4)}: ${call}`));
    expect(found.sort()).toEqual(DOORS.map(([file, call]) => `${file}: ${call}`).sort());
  });

  it.each(DOORS)("%s %s lands where it says", (_file, _call, lands) => {
    for (const [section, page, target] of lands) expect(configTarget(section, { page }), `${section}/${page ?? ""}`).toEqual(target);
  });
});
