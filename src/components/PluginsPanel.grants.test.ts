// @vitest-environment happy-dom
import { act, createElement, Fragment, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Bot, InstanceInfo } from "@/state/store";

const fixture = vi.hoisted(() => ({
  state: { pluginsSurface: "apps", bots: [] as unknown[], instances: [] as unknown[], config: null as unknown },
  dispatch: vi.fn(),
  admin: true as boolean | null,
  services: {} as Record<string, unknown>,
  after: undefined as unknown,
  email: null as boolean | null,
  extraCards: [] as string[],
  grants: {} as Record<string, { all: boolean; bots: string[] }>,
  puts: [] as Array<[string, unknown]>,
  deletes: [] as string[],
}));

vi.mock("@/state/store", () => ({
  api: vi.fn(async (path: string, init?: RequestInit) => {
    if (path === "/api/connectors/catalog") {
      const cards = ["apollo", ...fixture.extraCards].map((slug) => ({ slug, label: slug[0]!.toUpperCase() + slug.slice(1), blurb: "leads", logo: null, domain: null }));
      return { cards, source: "api", configured: true, mode: "self-hosted" };
    }
    if (path === "/api/resource-grants") {
      if (!fixture.grants) throw new Error("unread");
      return { grants: fixture.grants };
    }
    if (path.startsWith("/api/resource-grants/")) {
      const choice = JSON.parse(String(init!.body)) as { scope: string; bots?: string[] };
      fixture.puts.push([path, choice]);
      const state = { all: choice.scope === "all", bots: choice.bots ?? [] };
      fixture.grants[`app:${path.split("/").at(-1)!}`] = state;
      return state;
    }
    if (path.endsWith("/authorize")) return { url: "https://auth.example.com/connect" };
    if (path.startsWith("/api/connectors?services=")) return { services: { [path.slice("/api/connectors?services=".length)]: fixture.after } };
    if (init?.method === "DELETE") { fixture.deletes.push(path); return {}; }
    throw new Error(`unexpected ${path}`);
  }),
  useStore: () => ({ state: fixture.state, dispatch: fixture.dispatch }),
}));
vi.mock("@/lib/use-permission", async (importOriginal) => ({ ...await importOriginal<typeof import("@/lib/use-permission")>(), useCan: () => fixture.admin }));
vi.mock("@/lib/connected-apps", () => ({
  preloadConnectedApps: vi.fn(async () => ({ services: fixture.services, authoritative: true })),
  connectorStatusMemory: () => null,
  rememberConnectorStatus: () => {},
  ownAppsPossible: () => false,
}));
vi.mock("@/lib/connected-apps-cache", () => ({ readCachedInventory: () => null, writeCachedInventory: () => {} }));
vi.mock("@/lib/connector-oauth", () => ({
  reserveConnectionPage: () => ({ open: async () => true, cancel: () => {} }),
  reusableConnectionUrl: (page?: { url: string } | null) => page?.url ?? null,
}));
vi.mock("@/lib/product-events", () => ({ connectorConnect: vi.fn() }));
vi.mock("./McpServersPanel", () => ({ McpServersPanel: () => null }));
vi.mock("./github/GithubAppCard", () => ({ GITHUB_CARD_SEARCH: "github git", GITHUB_CARD_CATEGORIES: ["Developer tools"], GithubAppCard: () => null }));
vi.mock("@/lib/github-sign-in", () => ({ useGithubConnected: () => null, useGithubShown: () => true }));
vi.mock("./XCard", () => ({ X_CARD_SEARCH: "x", XCard: () => null }));
vi.mock("./PostizCard", () => ({ PostizCard: () => null }));
vi.mock("./EmailCard", () => ({
  EmailCard: ({ onConnection }: { onConnection: (connected: boolean | null) => void }) => {
    useEffect(() => onConnection(fixture.email), [onConnection]);
    return null;
  },
}));
vi.mock("./Avatar", () => ({ BotAvatar: () => null }));

import { resetGrants } from "@/lib/resource-grants";
import { AppGrantNotice, connectAppFromBot, showAppGrantNotice } from "./AppGrantPrompt";
const { PluginsPanel } = await import("./PluginsPanel");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const claude = { instanceId: "claude", capabilities: { composioMcp: true } } as unknown as InstanceInfo;
const bot = (id: string, extra: Partial<Bot> = {}) => ({ id, name: id[0]!.toUpperCase() + id.slice(1), color: "blue", modelSelection: { instanceId: "claude", model: "m" }, ...extra }) as unknown as Bot;
const active = { connected: true, accounts: [{ id: "ca_new", status: "ACTIVE" }] };

let host: HTMLDivElement;
let root: Root;
const flush = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
const open = async () => {
  await act(async () => root.render(createElement(Fragment, null, createElement(PluginsPanel), createElement(AppGrantNotice))));
  await flush();
};
const toast = () => document.body.querySelector<HTMLElement>("[data-access-toast]");
const tile = (slug = "apollo") => host.querySelector<HTMLElement>(`[data-app-tile="${slug}"]`)!;
const button = (scope: ParentNode, label: string) => Array.from(scope.querySelectorAll("button")).find((candidate) => candidate.textContent === label || candidate.getAttribute("aria-label") === label)!;
const prompt = () => host.querySelector<HTMLElement>("[data-app-grant-prompt]");
const option = (label: string) => Array.from(prompt()!.querySelectorAll("label")).find((one) => one.textContent === label)?.querySelector("input") as HTMLInputElement;
const click = (element: HTMLElement) => act(async () => { element.click(); });
const type = async (input: HTMLInputElement, value: string) => {
  await act(async () => {
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
};
/** Presses Connect, names the account, and lets one poll read the answer. */
const connectApp = async (slug: string) => {
  await click(tile(slug).querySelector("button")!);
  await type(tile(slug).querySelector("form input") as HTMLInputElement, "work");
  await act(async () => { tile(slug).querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })); });
  await flush();
  await settlePoll();
};
const connectApollo = () => connectApp("apollo");
const settlePoll = async () => {
  await act(async () => { vi.advanceTimersByTime(5_000); });
  await flush();
};
const writes = () => fixture.dispatch.mock.calls.map(([action]) => action).filter((action) => action.type === "updateBot");

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  fixture.state = { pluginsSurface: "apps", bots: [], instances: [claude], config: null };
  fixture.dispatch.mockReset();
  fixture.admin = true;
  fixture.services = {};
  fixture.after = active;
  fixture.email = null;
  fixture.extraCards = [];
  showAppGrantNotice(null);
  fixture.grants = {};
  fixture.puts = [];
  fixture.deletes = [];
  resetGrants();
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.useRealTimers();
});

/** Answers the question about who may use the app. */
const release = async (choice: "All bots" | "These bots" | "Nobody yet", ...names: string[]) => {
  await click(option(choice));
  for (const name of names) await click(option(name));
  await click(button(prompt()!, "Save"));
  await flush();
};
const sent = () => fixture.puts.map(([, choice]) => choice);
const connected = { apollo: { connected: true, accounts: [{ id: "ca_old", status: "ACTIVE" }] } };

describe("after connecting an app of the company", () => {
  it("asks who may use it, starting at nobody, and writes nothing until answered", async () => {
    fixture.state.bots = [bot("scout"), bot("ada")];
    await open();
    await connectApollo();
    expect(prompt()?.textContent).toContain("Which bots can use Apollo?");
    expect(option("Nobody yet").checked).toBe(true);
    expect(prompt()!.textContent).toContain("Releasing it also turns the app on in the chosen bots");
    expect(sent()).toEqual([]);
    expect(writes()).toEqual([]);
    expect(toast()).toBeNull();
  });

  it("releases it to all bots and turns it on where the bot keeps its own list, leaving bots whose apps are off", async () => {
    fixture.state.bots = [
      bot("scout", { connectorScopes: { apps: { slack: "read" } } }),
      bot("ada", { connectorTools: { slack: { tools: "*" } } }),
      bot("off", { composio: false }),
      bot("free"),
    ];
    await open();
    await connectApollo();
    await release("All bots");
    expect(fixture.puts).toEqual([["/api/resource-grants/app/apollo", { scope: "all" }]]);
    expect(writes()).toEqual([
      { type: "updateBot", botId: "scout", patch: { connectorScopes: { apps: { slack: "read", apollo: "read" }, accounts: { apollo: ["ca_new"] } } } },
      { type: "updateBot", botId: "ada", patch: { connectorScopes: { apps: { slack: "write", apollo: "read" }, accounts: { apollo: ["ca_new"] } }, connectorTools: { slack: { tools: "*" }, apollo: { tools: "*" } } } },
    ]);
    expect(prompt()).toBeNull();
    expect(toast()?.textContent).toContain("Your bots can now read Apollo.");
    expect(tile().textContent).toContain("Used by all bots");
  });

  it("releases it to these bots and turns it on in them, even where apps were off", async () => {
    fixture.state.bots = [bot("scout", { composio: false }), bot("ada", { composio: false })];
    await open();
    await connectApollo();
    await release("These bots", "Ada");
    expect(sent()).toEqual([{ scope: "bots", bots: ["ada"] }]);
    expect(writes()).toEqual([{ type: "updateBot", botId: "ada", patch: { composio: true, connectorScopes: { apps: { apollo: "read" }, accounts: { apollo: ["ca_new"] } } } }]);
    expect(tile().textContent).toContain("Used by Ada");
  });

  it("asks which of several accounts a bot that never had it gets, and gives back what it had to one that did", async () => {
    const accounts = [{ id: "ca_1", alias: "work", status: "ACTIVE" }, { id: "ca_2", alias: "home", status: "ACTIVE" }];
    fixture.services = { apollo: { connected: true, accounts } };
    fixture.state.bots = [bot("scout", { connectorScopes: { apps: {} } }), bot("ada", { connectorScopes: { apps: {}, off: { apollo: { level: "write", accounts: ["ca_1"] } } } })];
    showAppGrantNotice({ slug: "apollo", text: "x" });
    await open();
    await click(toast()!.querySelector("button")!);
    await flush();
    await click(option("All bots"));
    expect((button(prompt()!, "Save") as HTMLButtonElement).disabled).toBe(true);
    await click(option("home"));
    await click(button(prompt()!, "Save"));
    await flush();
    expect(writes().map((write) => write.patch)).toEqual([
      { connectorScopes: { apps: { apollo: "read" }, accounts: { apollo: ["ca_2"] } } },
      { connectorScopes: { apps: { apollo: "write" }, accounts: { apollo: ["ca_1"] } } },
    ]);
  });

  it("starts the bot it was connected from as checked, under these bots", async () => {
    fixture.state.bots = [bot("scout", { composio: false }), bot("ada", { composio: false })];
    connectAppFromBot(fixture.dispatch, "ada");
    await open();
    fixture.dispatch.mockClear();
    await connectApollo();
    expect(option("Nobody yet").checked).toBe(true);
    await release("These bots");
    expect(sent()).toEqual([{ scope: "bots", bots: ["ada"] }]);
    expect(writes().map((write) => write.botId)).toEqual(["ada"]);
  });

  it("releases it to nobody: no bot is written, and Change asks again", async () => {
    fixture.state.bots = [bot("scout")];
    await open();
    await connectApollo();
    await release("Nobody yet");
    expect(sent()).toEqual([{ scope: "none" }]);
    expect(writes()).toEqual([]);
    expect(toast()?.textContent).toBe("No bot uses Apollo yet.Change");
    await click(toast()!.querySelector("button")!);
    await flush();
    expect(prompt()).not.toBeNull();
  });

  it.each(["Close", "Cancel", "Escape", "the backdrop"])("releases nothing when dismissed by %s", async (how) => {
    fixture.state.bots = [bot("scout", { connectorScopes: { apps: {} } })];
    await open();
    await connectApollo();
    await click(option("All bots"));
    if (how === "Close" || how === "Cancel") await click(button(prompt()!, how));
    else if (how === "Escape") await act(async () => { window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })); });
    else await act(async () => { prompt()!.dispatchEvent(new MouseEvent("mousedown", { bubbles: true })); });
    expect(prompt()).toBeNull();
    expect(sent()).toEqual([]);
    expect(writes()).toEqual([]);
    expect(fixture.dispatch).not.toHaveBeenCalledWith({ type: "togglePlugins", open: false });
    expect(tile().textContent).toContain("Used by nobody yet");
  });

  it.each([
    ["the connection failed", { connected: false, accounts: [{ id: "ca_new", status: "FAILED" }] }],
  ])("asks nothing when %s", async (_what, after) => {
    fixture.state.bots = [bot("scout")];
    await open();
    fixture.after = after;
    await connectApollo();
    expect(prompt()).toBeNull();
    expect(sent()).toEqual([]);
  });

  it("asks nothing on a reconnect, and says the account is being signed in again", async () => {
    fixture.state.bots = [bot("scout")];
    fixture.services = { apollo: { connected: false, accounts: [{ id: "ca_old", status: "EXPIRED", alias: "work" }] } };
    await open();
    await click(button(tile(), "Reconnect"));
    await flush();
    await settlePoll();
    expect(prompt()).toBeNull();
    expect(fixture.deletes).toEqual(["/api/connectors/apollo/accounts/ca_old?replacing=1"]);
  });

  it("asks nothing when a second account of a connected app is added", async () => {
    fixture.state.bots = [bot("scout")];
    fixture.services = { apollo: { connected: true, accounts: [{ id: "ca_old", status: "ACTIVE" }] } };
    fixture.after = { connected: true, accounts: [{ id: "ca_old", status: "ACTIVE" }, { id: "ca_new", status: "ACTIVE" }] };
    await open();
    await click(button(tile(), "Add account"));
    await type(tile().querySelector("form input") as HTMLInputElement, "second");
    await act(async () => { tile().querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })); });
    await flush();
    await settlePoll();
    expect(prompt()).toBeNull();
  });
});

describe("changing who uses a connected app", () => {
  it("opens with the saved choice, and withdrawing it writes to no bot", async () => {
    fixture.state.bots = [bot("scout"), bot("ada")];
    fixture.services = connected;
    fixture.grants = { "app:apollo": { all: false, bots: ["scout"] } };
    await open();
    expect(tile().textContent).toContain("Used by Scout");
    await click(button(tile(), "Which bots can use Apollo?"));
    expect(option("These bots").checked).toBe(true);
    expect(option("Scout").checked).toBe(true);
    await release("Nobody yet");
    expect(sent()).toEqual([{ scope: "none" }]);
    expect(writes()).toEqual([]);
  });

  it("shows only the released bots on the tile, whatever their own lists say", async () => {
    fixture.state.bots = [bot("scout"), bot("ada")];
    fixture.services = connected;
    fixture.grants = { "app:apollo": { all: false, bots: ["ada"] } };
    await open();
    expect(Array.from(tile().querySelectorAll("[data-used-by-avatar]")).map((one) => one.getAttribute("data-used-by-avatar"))).toEqual(["ada"]);
  });

  it("claims no bot uses it while the releases are unread, nor to who can't read them", async () => {
    fixture.state.bots = [bot("scout", { connectorScopes: { apps: { apollo: "write" } } })];
    fixture.services = connected;
    fixture.grants = undefined as never;
    await open();
    expect(tile().querySelector("[data-used-by-avatar]")).toBeNull();
    expect(tile().textContent).not.toContain("Scout");
    await act(async () => root.unmount());
    root = createRoot(host);
    fixture.admin = false;
    await open();
    expect(tile().querySelector("[data-used-by-avatar]")).toBeNull();
    expect(tile().querySelector("[data-app-bots]")).toBeNull();
  });

  it("finds a bot by name in a long list", async () => {
    fixture.state.bots = ["scout", "ada", "bob", "cid", "dee", "eve", "fay", "gus", "hal"].map((id) => bot(id));
    fixture.services = connected;
    await open();
    await click(button(tile(), "Which bots can use Apollo?"));
    await click(option("These bots"));
    await type(prompt()!.querySelector<HTMLInputElement>('input[type="search"]')!, "ad");
    expect(option("Ada")).toBeDefined();
    expect(option("Scout")).toBeUndefined();
    await type(prompt()!.querySelector<HTMLInputElement>('input[type="search"]')!, "zzz");
    expect(prompt()!.textContent).toContain("No bots match.");
  });

  it("offers no change while the inventory can't be trusted", async () => {
    const { preloadConnectedApps } = await import("@/lib/connected-apps");
    vi.mocked(preloadConnectedApps).mockImplementationOnce(async () => ({ services: fixture.services as never, authoritative: false }));
    fixture.services = connected;
    await open();
    expect(button(tile(), "Which bots can use Apollo?")).toBeUndefined();
  });

  it("is not offered to who doesn't manage connections", async () => {
    fixture.admin = false;
    fixture.state.bots = [bot("scout")];
    fixture.services = connected;
    await open();
    expect(button(tile(), "Which bots can use Apollo?")).toBeUndefined();
    expect(prompt()).toBeNull();
  });

  it("leaves each person's own helper out of the choice", async () => {
    fixture.state.bots = [bot("scout"), bot("maus", { defaultBot: { person: "ada@acme.test" } } as Partial<Bot>)];
    fixture.services = connected;
    await open();
    await click(button(tile(), "Which bots can use Apollo?"));
    await click(option("These bots"));
    expect(option("Maus")).toBeUndefined();
    expect(option("Scout")).toBeDefined();
  });
});
