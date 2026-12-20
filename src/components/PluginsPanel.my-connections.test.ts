// @vitest-environment happy-dom
// With "My connections" on screen, each person's own apps are not offered again from the company's catalog.
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fixture = vi.hoisted(() => ({
  mine: null as Record<string, unknown> | null,
  state: { pluginsSurface: "apps", bots: [], instances: [], config: null } as Record<string, unknown>,
}));
const card = vi.hoisted(() => (slug: string, label: string) => ({ slug, label, blurb: label, logo: null, domain: null, categories: ["Productivity"] }));

vi.mock("@/state/store", () => ({
  api: vi.fn(async (path: string) => {
    const cards = [card("gmail", "Gmail"), card("googlecalendar", "Google Calendar"), card("slack", "Slack")];
    if (path === "/api/connectors/catalog") return { cards, source: "api", configured: true, mode: "managed", setup: "ready" };
    if (path.startsWith("/api/connectors/suggestions")) return { cards: [cards[0], cards[2]], pick: "picked" };
    if (path === "/api/team/my-connections" && fixture.mine) return fixture.mine;
    throw new Error(`unexpected ${path}`);
  }),
  useStore: () => ({ state: fixture.state, dispatch: () => {} }),
}));
vi.mock("./ServiceIcon", () => ({ ServiceIcon: () => null }));
vi.mock("@/lib/use-permission", async (importOriginal) => ({ ...await importOriginal<typeof import("@/lib/use-permission")>(), useCan: () => true }));
vi.mock("@/lib/connected-apps", () => ({
  preloadConnectedApps: vi.fn(async () => ({ services: {}, authoritative: true })),
  connectorStatusMemory: () => null,
  rememberConnectorStatus: () => {},
}));
vi.mock("@/lib/connected-apps-cache", () => ({ readCachedInventory: () => null, writeCachedInventory: () => {} }));
vi.mock("@/lib/product-events", () => ({ connectorConnect: vi.fn() }));
vi.mock("./McpServersPanel", () => ({ McpServersPanel: () => null }));
vi.mock("./github/GithubAppCard", () => ({ GITHUB_CARD_SEARCH: "github git", GITHUB_CARD_CATEGORIES: ["Developer tools"], GithubAppCard: () => null }));
vi.mock("@/lib/github-sign-in", () => ({ useGithubConnected: () => null, useGithubShown: () => false }));
vi.mock("./XCard", () => ({ X_CARD_SEARCH: "x", XCard: () => null }));
vi.mock("./PostizCard", () => ({ PostizCard: () => null }));
vi.mock("./EmailCard", () => ({ EmailCard: () => null }));
vi.mock("./Avatar", () => ({ BotAvatar: () => null }));

const { PluginsPanel } = await import("./PluginsPanel");
const { StoreSourceContext } = await import("@/state/store-context");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const source = { getState: () => fixture.state, subscribe: () => () => {}, dispatch: () => {} } as never;
let host: HTMLDivElement, root: Root;
const open = async () => {
  await act(async () => root.render(createElement(StoreSourceContext, { value: source }, createElement(PluginsPanel))));
  for (let turn = 0; turn < 3; turn += 1) await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
};
/** Every app the company's side of the screen offers, suggestions included. */
const offered = () => [...new Set([...host.querySelectorAll<HTMLElement>("[data-app-tile]")]
  .filter((tile) => !tile.closest("[data-my-connections]")).map((tile) => tile.dataset.appTile!))].sort();

beforeEach(() => {
  fixture.mine = null;
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); });

describe("the company's catalog beside My connections", () => {
  it("leaves out the apps the section lists while it is open, and keeps them while closed, so their tiles say why", async () => {
    for (const available of [true, false]) {
      fixture.mine = { available, apps: [{ slug: "gmail", name: "Gmail", connected: false }, { slug: "googlecalendar", name: "Google Calendar", connected: false }], bots: [] };
      await open();
      expect(host.querySelector("[data-my-connections]")).not.toBeNull();
      expect(offered(), String(available)).toEqual(available ? ["slack"] : ["gmail", "googlecalendar", "slack"]);
      act(() => root.unmount());
      root = createRoot(host);
    }
  });

  it("offers everything as before where there is no section", async () => {
    await open();
    expect(host.querySelector("[data-my-connections]")).toBeNull();
    expect(offered()).toEqual(["gmail", "googlecalendar", "slack"]);
  });
});
