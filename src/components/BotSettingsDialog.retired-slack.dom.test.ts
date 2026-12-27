// @vitest-environment happy-dom
// Neither bot screen asks for the Slack management route, which no server has (2026-12-26-04).
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Bot } from "@/state/store";

const shell = { advanced: false };
vi.mock("@/state/store", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/state/store")>();
  return {
    ...original,
    useStore: () => ({
      state: { ...original.initialState, settingsOpen: true, botSettingsExpandAccordion: true, botSettingsSection: "voice" },
      dispatch: vi.fn(),
      flushBotPatches: () => Promise.resolve(null),
    }),
  };
});
vi.mock("@/lib/interface-mode", () => ({ useAdvancedMode: () => shell.advanced, readAdvancedMode: () => shell.advanced, setAdvancedMode: vi.fn() }));

const { BotSettingsDialog } = await import("./BotSettingsDialog");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const scout: Bot = {
  id: "scout", threadId: "thread-scout", name: "Scout", title: "", description: "", soul: "Be brief.",
  notifications: true, color: "green", unread: false, messages: [],
  modelSelection: { instanceId: "claude", model: "claude-opus-5-5" },
};
let root: Root;
let host: HTMLDivElement;
let asked: string[] = [];

beforeEach(() => {
  asked = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    asked.push(String(url));
    return Response.json({ error: "not found" }, { status: 404 });
  }));
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

describe("the bot screens without the Slack row", () => {
  it.each([
    ["Simple", false, "[data-panel-settings]"],
    ["Advanced", true, "[data-bot-settings-section=voice]"],
  ])("%s mode never asks for slack-management", async (_mode, advanced, drawn) => {
    shell.advanced = advanced;
    await act(async () => { root.render(createElement(BotSettingsDialog, { bot: scout })); });
    await vi.waitFor(() => expect(host.querySelector(drawn)).not.toBeNull(), { timeout: 10_000 });
    expect(asked.filter((url) => url.includes("slack"))).toEqual([]);
    expect(host.querySelector('[data-bot-settings-section="slack"], [data-panel-row="slack"]')).toBeNull();
  });
});
