// Every line of the bot's configuration that a person changes on the screen has a tool a bot does it with, or a written
// reason to have none (2026-12-27-91, T12; the matrix is 2026-12-27-87's). A line added to the matrix fails here until said.
import { describe, expect, it } from "vitest";

import { CONFIG_MATRIX } from "../../src/testing/bot-config-matrix.ts";
import { fullInputSchema } from "../../server/drivers/agents-catalog.ts";
import { settingPermission } from "../../server/app-settings/permissions.ts";
import { botEntries } from "../../server/app-settings/registry-bots.ts";
import type { SettingEntry } from "../../server/app-settings/registry.ts";

/** `settings`: the app_settings rows; `fields`: those of `bots.settings`. */
type Line = { tools: string[]; settings?: string[]; fields?: string[] } | { none: string };
const tool = (...tools: string[]): Line => ({ tools });
const setting = (...settings: string[]): Line => ({ tools: ["app_settings"], settings });
const field = (...fields: string[]): Line => ({ tools: ["app_settings"], settings: ["bots.settings"], fields });
const none = (why: string): Line => ({ none: why });
const OWN_COMMAND = none("the person's own act in the conversation or on the screen; no bot does it for them");
const SCREEN = none("the person does it on the screen, where they see what it changes");

const LINES: Record<string, Line> = {
  "overview.setup": OWN_COMMAND,
  "identity.avatar": field("avatarId", "mascotBody", "mascotBodyColor"),
  "identity.picture": setting("bots.picture"),
  "identity.name": { tools: ["app_settings"], settings: ["bots.name", "bots.settings"], fields: ["title"] },
  "identity.description": field("description"),
  "identity.hide-own": setting("sidebar.showHelper"),
  "soul.text": field("soul"),
  "soul.file": none("comparing the file that changed outside takes reading both, on the screen"),
  "soul.changes": none("an earlier change is undone by the person, on its card"),
  "soul.reply-style": field("replyStyle"),
  "skills.switch": tool("studio", "skill_manage"),
  "skills.restore": SCREEN,
  "skills.library-switch": setting("bots.skills"),
  "skills.group-out": tool("studio"),
  "skills.review": none("reading a skill before turning it on is the person's review"),
  "skills.every-bot": setting("bots.skills"),
  "skills.remove": tool("skill_manage"),
  "skills.remove-every-bot": SCREEN,
  "skills.add": tool("skill_manage"),
  "skills.command": tool("skill_manage"),
  "skills.organization": SCREEN,
  "skills.workflows": SCREEN,
  "skills.native": tool("studio"),
  "memory.edit": tool("memory_update"),
  "memory.topics": tool("memory_update"),
  "memory.journal": SCREEN,
  "memory.thread-notes": tool("memory_update"),
  "memory.mine": tool("memory_update"),
  "memory.on": field("memoryEnabled"),
  "memory.upkeep": field("memoryUpkeep"),
  "memory.learn-me": field("memoryLearnAboutMe"),
  "memory.learn-rooms": none("a setting of the whole server, not of one bot"),
  "memory.model": SCREEN,
  "routines.switch": tool("trigger"),
  "routines.edit": tool("trigger", "delete_trigger"),
  "access.where": field("computer"),
  "access.cloud": field("autoStartVps"),
  "access.open-computer": OWN_COMMAND,
  "access.folder": none("the folder takes bots.trust and is chosen on the screen"),
  "access.apps": field("composio"),
  "access.app-level": tool("studio"),
  "access.app-tools": tool("studio"),
  "access.app-release": none("an app is connected and released through its own secure screen"),
  "access.mcp": tool("studio"),
  "access.mcp-add": tool("mcp_server"),
  "access.capabilities": setting("bots.tools"),
  "access.capability-profile": SCREEN,
  "access.web-research": field("xResearch"),
  "access.tool-scope": SCREEN,
  "access.browser": field("browser", "recordBrowserSteps"),
  "access.browser-logins": tool("request_sign_in"),
  "access.team-files": SCREEN,
  "access.always": field("stopAlwaysAllowing"),
  "access.bot-api": none("a key from outside is made and read by the person only"),
  "access.webhooks": tool("trigger", "delete_trigger"),
  "access.network": setting("bots.network"),
  "links.list": tool("agent_link"),
  "links.terms": tool("agent_link"),
  "links.askers": tool("agent_link"),
  "vault.items": tool("request_credential"),
  "model.default": setting("bots.model"),
  "model.fallback": field("fallback"),
  "model.check-work": field("imageModelSelection", "checkWork"),
  "model.light-turns": field("lightPeerTurns"),
  "model.cache": field("cacheKeepWarm"),
  "permissions.mode": setting("bots.approvalModes"),
  "permissions.free": setting("bots.approvalModes"),
  "permissions.conversation": none("the approval of one conversation is changed in that conversation's menu"),
  "permissions.commands": SCREEN,
  "permissions.sends": field("outbound"),
  "voice.voice": field("voice", "speakReplies"),
  "voice.live": SCREEN,
  "voice.service": SCREEN,
  "voice.notifications": field("notifications"),
  "people.access": tool("studio"),
  "people.unit": tool("group_setup"),
  "people.operators": none("no tool grants who operates a bot (2026-12-27-82)"),
  "records.history": SCREEN,
  "panel.threads": tool("start_thread"),
  "panel.try-asking": OWN_COMMAND,
  "panel.menu": setting("bots.pinned"),
  "panel.in-chat": OWN_COMMAND,
  "panel.remove": { tools: ["app_settings", "propose_bot_deletion"], settings: ["bots.archived"] },
};

const changed = CONFIG_MATRIX.filter((row) => row.changes === null || row.changes.length > 0);
const entries = botEntries({ bots: () => [], engines: () => [], patchBot: async () => null, restoreThreadMode: () => {} }, (spec) => spec as unknown as SettingEntry);
const settingsFields = (entries.find((entry) => entry.id === "bots.settings") as unknown as { allowed: string }).allowed;
const named = Object.values(LINES).filter((line): line is Extract<Line, { tools: string[] }> => "tools" in line);

describe("the bot's configuration and the tools that change it", () => {
  it("says, of every line a person changes, the tool or the reason", () => {
    expect(changed.map((row) => row.id).filter((id) => !(id in LINES))).toEqual([]);
    expect(Object.keys(LINES).filter((id) => !changed.some((row) => row.id === id))).toEqual([]);
  });

  it("names only tools, settings and fields there are", () => {
    for (const line of named) {
      for (const name of line.tools) expect(fullInputSchema(name), name).toBeDefined();
      for (const id of line.settings ?? []) expect(settingPermission(id), id).not.toBe("server.manage");
      for (const name of line.fields ?? []) expect(settingsFields, name).toContain(name);
    }
  });
});
