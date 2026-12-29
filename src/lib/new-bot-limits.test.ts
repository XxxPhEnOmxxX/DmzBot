import { describe, expect, it } from "vitest";
import { lessSettings, NO_LESS, startingApps, startingLevels, startingServers, type NewBotStart } from "./new-bot-limits";

const open: NewBotStart = {
  limits: {}, engine: "claudeAgent", personApps: ["gmail", "googlecalendar"],
  apps: [{ slug: "slack", on: true }, { slug: "notion", on: true }],
  mcp: [{ name: "crm", on: true }, { name: "erp", on: true }, { name: "parado", on: false }],
};
const names = (start: NewBotStart) => startingApps(start).map(({ slug, level }) => `${slug}:${level}`);

describe("what a new bot would have", () => {
  it("lists the company's apps, each person's and Email, all whole when nothing limits them", () => {
    expect(names(open)).toEqual(["email:write", "gmail:write", "googlecalendar:write", "notion:write", "slack:write"]);
    expect(startingApps(open).map(({ label }) => label)).toEqual(["Email", "Gmail", "Google Calendar", "Notion", "Slack"]);
    expect(startingServers(open)).toEqual(["crm", "erp"]);
  });
  it("leaves out what the default takes away: an app off, with no account or with no tool", () => {
    expect(names({ ...open, limits: { connectorScopes: { apps: { slack: "read", notion: "write", gmail: "write" }, accounts: { notion: [] } } } })).toEqual(["gmail:write", "slack:read"]);
    expect(names({ ...open, limits: { connectorTools: { slack: { tools: ["SLACK_SEARCH"] } } } })).toEqual(["slack:write"]);
    expect(names({ ...open, limits: { composio: false } })).toEqual([]);
  });
  it("offers the default level and the more closed ones the engine has", () => {
    const levels = (start: NewBotStart) => { const { normal, options } = startingLevels(start); return [normal, options.map(({ mode }) => mode)]; };
    expect(levels(open)).toEqual(["full", ["ask", "edits", "auto", "full"]]);
    expect(levels({ ...open, engine: "codex" })).toEqual(["full", ["ask", "auto", "full"]]);
    expect(levels({ ...open, engine: undefined })).toEqual(["full", ["ask", "auto", "full"]]);
    expect(levels({ ...open, limits: { approvalMode: "edits" } })).toEqual(["edits", ["ask", "edits"]]);
    // A default the engine has not still shows as what it is.
    expect(levels({ ...open, engine: "codex", limits: { approvalMode: "edits" } })).toEqual(["edits", ["ask", "edits"]]);
    expect(levels({ ...open, engine: "antigravityAgent", limits: { approvalMode: "auto" } })).toEqual(["ask", ["ask"]]);
  });
});

describe("what is asked of the server", () => {
  it("nothing at all when nothing was taken", () => {
    expect(lessSettings(open, NO_LESS)).toEqual({});
    expect(lessSettings(open, { level: "full", noComputer: false, apps: { slack: "write" }, serversOff: ["parado"] })).toEqual({});
  });
  it("the first app taken names every other one, each person's and Email included", () => {
    expect(lessSettings(open, { ...NO_LESS, apps: { slack: null, gmail: "read" } })).toEqual({
      connectorScopes: { apps: { email: "write", gmail: "read", googlecalendar: "write", notion: "write" } },
    });
  });
  it("every app off is a list with none", () => {
    expect(lessSettings(open, { ...NO_LESS, apps: Object.fromEntries(startingApps(open).map(({ slug }) => [slug, null])) })).toEqual({ connectorScopes: { apps: {} } });
  });
  it("within the default: its accounts stay, and an app it only lets read is never asked to write", () => {
    const limits = { connectorScopes: { apps: { slack: "read" as const, notion: "write" as const, sigiloso: "write" as const }, accounts: { slack: ["ca_1"], notion: ["ca_2"] } } };
    expect(lessSettings({ ...open, limits }, { ...NO_LESS, apps: { slack: "write", notion: null } })).toEqual({ connectorScopes: { apps: { slack: "read" }, accounts: { slack: ["ca_1"] } } });
  });
  it("the servers left, the level and no computer", () => {
    expect(lessSettings(open, { level: "ask", noComputer: true, apps: {}, serversOff: ["erp"] })).toEqual({ approvalMode: "ask", computer: "off", mcpServers: ["crm"] });
    expect(lessSettings(open, { ...NO_LESS, serversOff: ["crm", "erp"] })).toEqual({ mcpServers: [] });
  });
  it("never a level over the default, as when it was changed meanwhile, nor a computer already off", () => {
    expect(lessSettings({ ...open, limits: { approvalMode: "ask", computer: "off" } }, { ...NO_LESS, level: "auto", noComputer: true })).toEqual({});
  });
});
