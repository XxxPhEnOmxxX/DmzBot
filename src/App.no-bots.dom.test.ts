// @vitest-environment happy-dom
// "No bots yet" offers to create one in the main area, to whoever the server lets create bots.
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import type { Permission } from "../shared/identity/permissions";
import { forgetIdentity, reloadIdentity } from "./identity/use-identity";
import { initialState, type Action, type AppState } from "./state/store";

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
async function render(permissions: Permission[], patch: Partial<AppState> = {}) {
  forgetIdentity();
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => new Response(JSON.stringify(String(input).endsWith("/identity/me")
    ? { person: { id: "p1", email: "a@example.test", name: "Ada", profile: { id: "x", kind: "custom", name: "X" } }, permissions }
    : {}), { status: 200, headers: { "content-type": "application/json" } })));
  await reloadIdentity();
  state = { ...initialState, connected: true, hydrated: true, bots: [], ...patch };
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  flushSync(() => root.render(createElement(App)));
  unmount = () => { root.unmount(); container.remove(); };
}
const action = () => document.querySelector<HTMLButtonElement>("main[data-app-loading] button");
afterEach(() => { unmount(); dispatched = []; forgetIdentity(); vi.unstubAllGlobals(); });

it("creates a bot from the main area", async () => {
  await render(["bots.create"]);
  expect(action()?.textContent).toBe("New bot");
  action()!.click();
  expect(dispatched).toContainEqual({ type: "newBot" });
});

it("offers nothing to someone who cannot create bots", async () => {
  await render([]);
  expect(document.querySelector("main[data-app-loading]")?.textContent).toContain("No bots yet");
  expect(action()).toBeNull();
});

it("offers nothing while the bots cannot be read", async () => {
  await render(["bots.create"], { connected: false });
  expect(action()).toBeNull();
});
