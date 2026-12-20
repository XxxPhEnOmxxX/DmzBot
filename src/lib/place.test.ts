import { describe, expect, it } from "vitest";
import { effectivePlace, isComputerPlace, personPin, placeLabelKey, liveScreenPlace, shownPlace, toolPlace } from "./place";
import { toolSurfaceKind } from "../../shared/tool-surface";

describe("where a conversation works", () => {
  it("lets the conversation's pin win over the bot's Works on, except Off", () => {
    expect(effectivePlace({ computer: "cloud" }, { surface: "browser" })).toBe("browser");
    expect(effectivePlace({ computer: "off" }, { surface: "browser" })).toBe("off");
    expect(effectivePlace({ computer: "cloud" }, null)).toBe("cloud");
    expect(effectivePlace({ computer: undefined }, undefined)).toBe("auto");
  });

  it("reads an old pin on a VM or this computer as a browser pin, as the server does", () => {
    for (const surface of ["vm", "local"] as const) {
      expect(effectivePlace({ computer: "cloud" }, { surface })).toBe("browser");
      expect(effectivePlace({ computer: "off" }, { surface })).toBe("off");
      expect(personPin({ surface })).toBe("browser");
      expect(personPin({ surface, surfaceAuto: true })).toBeUndefined();
    }
  });

  it("names places with one label key each", () => {
    expect(placeLabelKey("cloud")).toBe("place.cloud");
    expect(placeLabelKey("auto")).toBe("place.auto");
    expect(isComputerPlace("vm")).toBe(true);
    expect(isComputerPlace("browser")).toBe(false);
    expect(isComputerPlace("auto")).toBe(false);
  });

  it("gives browser tools the browser, computer tools the conversation's computer, and other tools nothing", () => {
    expect(toolPlace("agent_browser_snapshot", "cloud")).toBe("browser");
    expect(toolPlace("mcp__browser__browser_click", "vm")).toBe("browser");
    expect(toolPlace("mcp__computer__screenshot", "cloud")).toBe("cloud");
    expect(toolPlace("click", "local")).toBe("local");
    expect(toolPlace("computer_exec", "vm")).toBe("vm");
    expect(toolPlace("browser_click", "cloud")).toBe("cloud");
    expect(toolPlace("screenshot", "auto")).toBeNull();
    expect(toolPlace("screenshot", "browser")).toBeNull();
    for (const name of ["Bash", "Read", "list_bots", "recall", "propose_routine", "mcp__agents__ask_bot"]) {
      expect(toolPlace(name, "cloud"), name).toBeNull();
    }
  });

  it("knows when a running tool call is using the bot's screen", () => {
    const messages = [
      { id: "old-click", tool: { name: "mcp__computer__click" } },
      { id: "text" },
      { id: "bash", tool: { name: "Bash" } },
      { id: "snap", tool: { name: "mcp__browser__browser_snapshot" } },
      { id: "shot", tool: { name: "screenshot" } },
      { id: "done", tool: { name: "mcp__browser__browser_navigate", ok: true } },
    ];
    expect(liveScreenPlace(messages, new Set(), "cloud")).toBeNull();
    expect(liveScreenPlace(messages, new Set(["bash"]), "cloud")).toBeNull();
    expect(liveScreenPlace(messages, new Set(["bash", "snap"]), "auto")).toBe("browser");
    expect(liveScreenPlace(messages, new Set(["shot"]), "cloud")).toBe("cloud");
    expect(liveScreenPlace(messages, new Set(["shot"]), "auto")).toBeNull();
    expect(liveScreenPlace(messages, new Set(["text"]), "cloud")).toBeNull();
    expect(liveScreenPlace(messages, new Set(["done", "bash"]), "cloud")).toBeNull();
  });

  it("classifies tool names without guessing computer for unrelated tools", () => {
    expect(toolSurfaceKind("agent_browser_open")).toBe("browser");
    expect(toolSurfaceKind("browser__snapshot")).toBe("browser");
    expect(toolSurfaceKind("computer__click")).toBe("computer");
    expect(toolSurfaceKind("hotkey")).toBe("computer");
    expect(toolSurfaceKind("Bash")).toBeNull();
    expect(toolSurfaceKind("mcp__agents__list_bots")).toBeNull();
  });
});

describe("a saved place a server does not have", () => {
  const on = { features: { browser: true } };

  it.each(["local", "vm"] as const)("shows %s as the browser when the bot's browser is on", (place) => {
    expect(shownPlace(place, {}, on)).toBe("browser");
    expect(shownPlace(place, { browser: true }, on)).toBe("browser");
  });

  it.each(["local", "vm"] as const)("shows %s as Off when the browser is off for the bot or the server", (place) => {
    expect(shownPlace(place, { browser: false }, on)).toBe("off");
    expect(shownPlace(place, {}, { features: { browser: false } })).toBe("off");
    expect(shownPlace(place, {}, null)).toBe("off");
  });

  it("leaves every other place as it is saved", () => {
    for (const place of ["cloud", "browser", "off", "auto", undefined] as const) expect(shownPlace(place, {}, on)).toBe(place);
  });
});
