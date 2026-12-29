// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { setLocale } from "@/lib/i18n";
import { resetGrants } from "@/lib/resource-grants";
import type { Bot } from "@/state/store";

const fixture = vi.hoisted(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  return { api: vi.fn(), dispatch: vi.fn(), admin: false, patch: vi.fn(), apps: {} as unknown, mcpDown: false };
});
vi.mock("@/state/store", () => ({ api: fixture.api }));
vi.mock("@/state/store-select", () => ({ sameFields: Object.is, useStoreDispatch: () => fixture.dispatch, useStoreSelector: () => undefined }));
vi.mock("@/lib/use-permission", () => ({ useCan: () => fixture.admin }));
vi.mock("@/lib/mcp-servers", async (original) => ({
  ...await original<typeof import("@/lib/mcp-servers")>(),
  useMcpServers: () => fixture.mcpDown ? { servers: null, error: true, refresh: vi.fn() } : ({ servers: [{ name: "crm", enabled: true }, { name: "notes", enabled: true }, { name: "mine", enabled: true, bot: "scout" }], error: false, refresh: vi.fn() }),
}));
vi.mock("./BotEditorContext", () => ({ useBotEditor: () => ({ draft: false }) }));
vi.mock("./bot-capabilities", async (original) => ({ ...await original<typeof import("./bot-capabilities")>(), useBotCapabilities: () => ({ answer: "loading", load: vi.fn() }) }));
vi.mock("./ProposalStatus", () => ({ ProposalStatus: () => null }));
vi.mock("./ToolBudgetLine", () => ({ ToolBudgetLine: () => null }));

vi.mock("./useBotApps", async (original) => ({ ...await original<typeof import("./useBotApps")>(), useBotApps: () => fixture.apps }));

import { AppsPage } from "../bot-panel/pages";
import { McpServersCard } from "./McpServersCard";

const bot = { id: "scout", name: "Scout" } as Bot;
let host: HTMLDivElement;
let root: Root;
let answer: { mcp: Array<{ name: string; released: boolean }>; apps: Array<{ slug: string; released: boolean }> };

const settle = () => act(async () => { for (let turn = 0; turn < 8; turn += 1) await Promise.resolve(); });
const row = (name: string) => host.querySelector<HTMLElement>(`[data-mcp-row="${name}"]`)!;
const toggle = (name: string) => row(name).querySelector('[role="switch"]');
const mount = async () => {
  await act(async () => root.render(createElement(McpServersCard, { bot, patch: fixture.patch })));
  await settle();
};

beforeEach(() => {
  setLocale("en");
  resetGrants();
  fixture.admin = false;
  fixture.mcpDown = false;
  answer = { mcp: [{ name: "crm", released: true }, { name: "notes", released: false }, { name: "mine", released: false }], apps: [] };
  fixture.api.mockReset().mockImplementation(async (path: string) => {
    if (path === "/api/bots/scout/resources") return answer;
    throw new Error(`unexpected ${path}`);
  });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

it("says a person does not manage the servers instead of a failure to read them, which stays for who does", async () => {
  fixture.mcpDown = true;
  await mount();
  expect(host.textContent).toContain("You don't manage this organization's apps");
  expect(host.querySelector('[role="alert"]')).toBeNull();
  fixture.admin = true;
  await mount();
  expect(host.querySelector('[role="alert"]')?.textContent).toContain("Could not refresh MCP servers");
});

describe("a bot's MCP servers", () => {
  it("gives a switch only to a server released to the bot, and tells the owner to ask", async () => {
    await mount();
    expect(toggle("crm")).not.toBeNull();
    expect(toggle("notes")).toBeNull();
    expect(row("notes").textContent).toContain("Ask an administrator");
  });

  it("sends who manages connections to Apps instead", async () => {
    fixture.admin = true;
    await mount();
    expect(row("notes").textContent).toContain("Release it in Apps");
  });

  it("leaves a server the bot keeps for itself as it was", async () => {
    await mount();
    expect(toggle("mine")).not.toBeNull();
  });
});

describe("a bot's apps", () => {
  const app = (slug: string, label: string) => ({ slug, label, blurb: "", card: { logo: null, domain: null, label }, scope: "write" as const });
  const page = async () => {
    const derived = { patch: fixture.patch, canUseConnectedApps: true } as never;
    await act(async () => root.render(createElement(AppsPage, { bot, derived } as never)));
    await settle();
  };
  const appRow = (slug: string) => host.querySelector<HTMLElement>(`[data-simple-app="${slug}"]`)!;

  beforeEach(() => {
    fixture.apps = { phase: "ready", apps: [app("apollo", "Apollo"), app("slack", "Slack")], connectedSlugs: ["apollo", "slack"] };
    answer = { mcp: [{ name: "crm", released: true }, { name: "notes", released: false }], apps: [{ slug: "apollo", released: false }] };
  });

  it("switches the first app off without taking away the ones each person connects for themselves", async () => {
    fixture.apps = { ...fixture.apps as object, personApps: ["gmail", "outlook"] };
    await page();
    await act(async () => appRow("slack").querySelector<HTMLElement>('[role="switch"]')!.click());
    expect(fixture.patch.mock.lastCall![0].connectorScopes).toEqual({ apps: { apollo: "write", gmail: "write", outlook: "write" }, off: { slack: { level: "write" } } });
  });

  it("picks the first tools of one app without taking away those of the apps each person connects", async () => {
    fixture.admin = true;
    fixture.apps = { ...fixture.apps as object, personApps: ["gmail", "outlook"] };
    const { AppsCard } = await import("./AppsCard");
    await act(async () => root.render(createElement(AppsCard, { bot, derived: { patch: fixture.patch, canUseConnectedApps: true, connectedAppsConfigured: true, connectedAppsEnabled: true, connectorGrantState: "all" } } as never)));
    await settle();
    const press = async (found: HTMLElement | undefined) => { await act(async () => found!.click()); await settle(); };
    await press([...host.querySelectorAll<HTMLElement>("button[aria-expanded]")].find((one) => one.textContent!.startsWith("slack")));
    await press([...host.querySelectorAll<HTMLElement>("button")].find((one) => one.textContent === "All tools"));
    expect(Object.keys(fixture.patch.mock.lastCall![0].connectorTools).toSorted()).toEqual(["apollo", "gmail", "outlook", "slack"]);
  });

  it("gives no switch for an app or server not released to the bot, however its own lists are set", async () => {
    await page();
    expect(appRow("apollo").querySelector('[role="switch"]')).toBeNull();
    expect(appRow("apollo").textContent).toContain("Ask an administrator");
    // Not an app of the company (a person's own, Email): nothing to release.
    expect(appRow("slack").querySelector('[role="switch"]')).not.toBeNull();
    expect(host.querySelector('[data-simple-mcp="notes"] [role="switch"]')).toBeNull();
    expect(host.querySelector('[data-simple-mcp="crm"] [role="switch"]')).not.toBeNull();
  });
});
