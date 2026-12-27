// @vitest-environment happy-dom
// An action's error is shown where the person is, once: in the conversation, or else by the app itself.
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { initialState, type Action, type AppState, type Bot } from "./state/store";

const bot: Bot = {
  id: "pepper", threadId: "side", name: "Pepper", title: "", description: "", color: "green",
  notifications: true, unread: false, busy: false, messages: [], modelSelection: { instanceId: "test", model: "m" },
};
let state: AppState;
let dispatched: Action[] = [];
vi.mock("./state/store", async (original) => ({
  ...await original<typeof import("./state/store")>(),
  StoreProvider: ({ children }: { children: unknown }) => children,
  useStore: () => ({ state, dispatch: (action: Action) => { dispatched.push(action); }, flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} }),
}));
vi.mock("./lib/analytics", () => ({ initAnalytics: () => {}, track: () => {}, emailGateDone: () => true }));
const { default: App } = await import("./App");

let unmount = () => {};
const render = (patch: Partial<AppState>) => {
  vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 200, headers: { "content-type": "application/json" } })));
  state = { ...initialState, connected: true, hydrated: true, selectedId: bot.id, bots: [bot], error: "routine refused", ...patch };
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  flushSync(() => root.render(createElement(App)));
  unmount = () => { root.unmount(); container.remove(); };
};
const alerts = () => [...document.querySelectorAll('[role="alert"]')].filter((alert) => alert.textContent?.includes("routine refused"));
afterEach(() => { unmount(); dispatched = []; vi.unstubAllGlobals(); });

it("shows it on a screen that is not a conversation, and dismisses it", () => {
  render({ activeView: "routines" });
  expect(alerts()).toHaveLength(1);
  alerts()[0]!.querySelector("button")!.click();
  expect(dispatched).toContainEqual({ type: "error", message: null });
});

it("leaves it to the conversation when one is on screen", () => {
  render({ activeView: "chat" });
  expect(alerts()).toHaveLength(1);
  expect(alerts()[0]!.closest("[data-shell-error]")).toBeNull();
});

it("shows it above a window that covers the conversation", () => {
  render({ activeView: "chat", appSettingsOpen: true });
  expect(alerts().filter((alert) => alert.closest("[data-shell-error]"))).toHaveLength(1);
});
