// @vitest-environment happy-dom
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLocale, t } from "@/lib/i18n";
import { resetGrants } from "@/lib/resource-grants";
import type { StudioAction, StudioItem, StudioNode, StudioView } from "../../../../shared/studio";

const fixture = vi.hoisted(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  return { bot: {} as Record<string, unknown>, manages: true, dispatch: (_action: unknown) => {} };
});
vi.mock("@/state/store-select", async (original) => ({ ...await original<typeof import("@/state/store-select")>(), useStoreDispatch: () => fixture.dispatch,
  useStoreSelector: (pick: (state: unknown) => unknown) => pick({ bots: [fixture.bot], routines: [], config: { composio: { configured: true } }, instances: [{ instanceId: "claude", capabilities: { composioMcp: true } }] }) }));
vi.mock("@/lib/use-permission", async (original) => ({ ...await original<typeof import("@/lib/use-permission")>(), useCan: () => fixture.manages }));

import { forgetConnectedApps } from "@/lib/connected-apps";
import { ToolsNode } from "./ToolsNode";

const may = (op: string): StudioAction[] => [{ op, allowed: true }];
const item = (family: "mcp" | "app", name: string, more: Partial<StudioItem> = {}): StudioItem =>
  ({ id: `bot:led/${family}/${name}`, holder: "bot:led", family, name, meaning: "granted", origin: { kind: "inherited", from: "unit:buy" }, can: may(family === "mcp" ? "set_bot_servers" : "set_bot_app"), ...more });
const account = (id: string, alias: string) => ({ id, alias, status: "ACTIVE" });
const OFF = { origin: { kind: "blocked" as const, from: "unit:buy" } };

let host: HTMLDivElement, root: Root, items: StudioItem[], unavailable: string[], has: StudioNode["has"], stale: boolean, services: Record<string, unknown>, servers: unknown[], released: { mcp: unknown[]; apps: unknown[] }, email: unknown;
let calls: { method: string; path: string; body?: any }[], reload: ReturnType<typeof vi.fn<() => void>>, refuse: string | null;

const settle = () => act(async () => { for (let turn = 0; turn < 60; turn += 1) await Promise.resolve(); await new Promise((go) => setTimeout(go, 0)); });
const draw = async () => {
  const view: StudioView = { version: "1", root: "company", places: [], links: [], unavailable, items, nodes: [{ id: "bot:led", kind: "bot", name: "Cotações", can: [], ...(has && { has }) }, { id: "unit:buy", kind: "unit", name: "Compras", can: [] }] };
  await act(async () => root.render(h(ToolsNode, { bot: "bot:led", view, hold: () => () => {}, stale, reload })));
  await settle();
};
const row = (id: string) => host.querySelector<HTMLElement>(`[data-studio-item="bot:led/${id}"]`)!;
const toggle = (id: string) => row(id).querySelector<HTMLButtonElement>("[role=switch]");
const button = (name: string, where: ParentNode = document) => [...where.querySelectorAll<HTMLButtonElement>("button")].find((one) => (one.getAttribute("aria-label") ?? one.textContent) === name);
const press = async (what: HTMLElement | null | undefined) => { await act(async () => what!.click()); await settle(); };
const wrote = () => calls.filter(({ method }) => method !== "GET");

beforeEach(() => {
  setLocale("en");
  resetGrants(); forgetConnectedApps();
  fixture.manages = true;
  fixture.dispatch = vi.fn();
  fixture.bot = { id: "led", name: "Cotações", threadId: "t1", modelSelection: { instanceId: "claude", model: "m" }, tasks: [], messages: [] };
  items = [item("mcp", "estoque"), item("app", "slack")];
  unavailable = []; has = undefined; stale = false; services = { slack: { connected: true, accounts: [account("ca_1", "Vendas"), account("ca_2", "Compras")] } };
  servers = [{ name: "estoque", enabled: true }]; released = { mcp: [], apps: [] }; email = {}; calls = []; refuse = null;
  reload = vi.fn<() => void>();
  vi.stubGlobal("fetch", vi.fn(async (path: string, init?: RequestInit) => {
    const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
    const method = init?.method ?? "GET", body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ method, path, ...(body ? { body } : {}) });
    if (path === "/api/connectors/connected") return reply({ configured: true, services });
    if (path === "/api/connectors/tools") return reply({ configured: true, services: { slack: [{ name: "SLACK_SEND_MESSAGE" }, { name: "SLACK_LIST_CHANNELS", description: "Every channel" }] } });
    if (path === "/api/mcp/servers") return reply({ servers });
    if (path === "/api/email") return reply(email);
    if (path === "/api/bots/led/resources") return reply(released);
    if (path === "/api/bots/led/tool-budget") return reply({ budget: { listed: 40, limit: 128, servers: [] } });
    if (path === "/api/bots/led/capabilities") return reply({ capabilities: [], mcpCalls: { estoque: 12 } });
    if (path === "/api/bots?messages=0") return reply({ bots: [fixture.bot] });
    if (path === "/api/bots/led" && method === "PATCH") {
      if (refuse) return reply({ error: refuse }, 403);
      fixture.bot = Object.fromEntries(Object.entries({ ...fixture.bot, ...body }).filter(([, value]) => value !== null));
      return reply({ bot: fixture.bot });
    }
    if (path === "/api/studio/apply") return reply({ change: "c1", undoable: true });
    if (path === "/api/studio/preview") return reply({ mark: "m1", confirm: true, lines: ["It goes back only reading"], shown: [], gains: [], losses: [], hidden: false, undoable: true });
    return reply({});
  }));
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

describe("what the bot has", () => {
  it("names each app and server, where it came from, how much it was used, and the tool budget", async () => {
    await draw();
    expect(row("app/slack").textContent).toContain("Slack");
    expect(row("app/slack").textContent).toContain("Inherited from Compras");
    expect(row("mcp/estoque").textContent).toContain("12");
    expect(host.querySelector("[data-tool-budget]")!.textContent).toContain("128");
  });

  it("leaves an app out at once by the Studio's operation, calling it by its name, and gives it back only after the preview", async () => {
    await draw();
    await press(toggle("app/slack"));
    expect(wrote()).toEqual([{ method: "POST", path: "/api/studio/apply", body: { operations: [{ op: "set_bot_app", bot: "led", app: "slack", blocked: true }] } }]);
    expect(row("app/slack").textContent).toContain("Blocked on this bot: Slack");
    items = [item("mcp", "estoque"), item("app", "slack", OFF)];
    fixture.bot = { ...fixture.bot, connectorScopes: { apps: {}, off: { slack: { level: "read" } } } };
    await draw();
    calls = [];
    await press(toggle("app/slack"));
    expect(wrote().map(({ path }) => path)).toEqual(["/api/studio/preview"]);
    expect(row("app/slack").textContent).toContain("It goes back only reading");
  });

  it("says why, in place of the switch, for who may not use it", async () => {
    items = [item("mcp", "estoque", { can: [{ op: "set_bot_servers", allowed: false, reason: "manages-bot" }] })];
    await draw();
    expect(toggle("mcp/estoque")).toBeNull();
    expect(row("mcp/estoque").textContent).toContain("You don't manage this bot");
  });

  it("lists what was not released to the bot with no switch, and why", async () => {
    released = { mcp: [{ name: "fiscal", released: false }], apps: [{ slug: "gmail", released: false }] };
    servers = [...servers, { name: "fiscal", enabled: true }, { name: "alheio", enabled: true, bot: "other" }];
    services = { ...services, gmail: { connected: true, accounts: [account("ca_9", "Geral")] } };
    await draw();
    const kept = [...host.querySelectorAll("[data-studio-withheld]")];
    expect(kept.map((one) => one.textContent)).toEqual(["GmailRelease it in Apps", "fiscalRelease it in Apps"]);
    expect(kept.some((one) => one.querySelector("[role=switch]"))).toBe(false);
  });

  it("lists the email, which nobody releases and the reading does not name", async () => {
    email = { state: "connected" };
    await draw();
    await press(toggle("app/email"));
    expect(wrote()[0]!.body.operations).toEqual([{ op: "set_bot_app", bot: "led", app: "email", blocked: true }]);
  });

  it("gives no switch to a server that is off for everyone", async () => {
    items = [item("mcp", "estoque", { state: "disabled" })];
    await draw();
    expect(toggle("mcp/estoque")).toBeNull();
    expect(row("mcp/estoque").textContent).toContain(t("botAccess.mcpDisabled"));
  });

  it("does not tell what did not load as nothing", async () => {
    items = []; unavailable = ["app"];
    await draw();
    expect(host.textContent).not.toContain("No tool is released");
    await press(button("Try again"));
    expect(reload).toHaveBeenCalledTimes(1);
    unavailable = []; services = {}; forgetConnectedApps();
    await act(async () => root.render(null));
    await draw();
    expect(host.textContent).toContain("No tool is released to this bot yet");
  });
});

describe("before its items came", () => {
  beforeEach(() => { items = []; has = { mcp: ["estoque"], app: ["slack"] }; });

  it("says it is loading: no app as the bot's own, no switch, and no word that there is nothing", async () => {
    fixture.bot = { ...fixture.bot, mcpServers: ["estoque"] };
    await draw();
    expect(host.querySelector("[data-studio-waiting]")?.textContent).toBe("Loading…");
    expect(host.querySelectorAll("[data-studio-item], [data-studio-withheld]")).toHaveLength(0);
    expect(host.textContent).not.toContain("No tool is released");
    expect(button("Use all"), "what it would give back is not known").toBeUndefined();
    has = undefined; items = [item("mcp", "estoque"), item("app", "slack", OFF)];
    await draw();
    expect(host.querySelector("[data-studio-waiting]")).toBeNull();
    expect([row("mcp/estoque"), row("app/slack")]).not.toContain(null);
    expect(button("Use all")).toBeDefined();
  });

  it("offers to try again when they could not be read", async () => {
    stale = true;
    await draw();
    expect(host.querySelector("[data-studio-waiting]")).toBeNull();
    await press(button("Try again"));
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("says there is nothing where the names are only of something else", async () => {
    has = { memory: ["MEMORY.md"] }; services = {}; forgetConnectedApps();
    await draw();
    expect(host.textContent).toContain("No tool is released to this bot yet");
  });
});

describe("over all of them", () => {
  it("switches every app off and back, and says of each app that they are off", async () => {
    await draw();
    await press(button("Allow this bot to use connected apps"));
    expect(wrote().at(-1)!.body).toEqual({ composio: false });
    items = [item("app", "slack", { ...OFF, can: [{ op: "set_bot_app", allowed: false, reason: "apps-off" }] })];
    await draw();
    expect(row("app/slack").textContent).toContain("connected apps are all switched off");
    await press(button("Undo"));
    expect(wrote().at(-1)!.body).toEqual({ composio: true });
  });

  it("says whether it uses every server or a list, and shows which come back before using all", async () => {
    await draw();
    expect(host.textContent).toContain("Uses every MCP server released to it");
    expect(button("Use all")).toBeUndefined();
    fixture.bot = { ...fixture.bot, mcpServers: ["estoque"] };
    items = [item("mcp", "estoque"), item("mcp", "fiscal", OFF)];
    await draw();
    expect(host.textContent).toContain("Uses only the MCP servers picked for it");
    await press(button("Use all"));
    const asked = host.querySelector("[data-studio-inline-preview]")!;
    expect(asked.querySelectorAll("li")).toHaveLength(1);
    expect(asked.textContent).toContain("fiscal");
    expect(wrote()).toEqual([]);
    await press(button("Apply", asked));
    expect(wrote()).toEqual([{ method: "PATCH", path: "/api/bots/led", body: { mcpServers: null } }]);
  });

  it("offers to connect more only to who manages connections", async () => {
    await draw();
    expect(button("Connect an app…")).toBeDefined();
    fixture.manages = false;
    await draw();
    expect([button("Connect an app…"), button("Add an MCP server…")]).toEqual([undefined, undefined]);
  });
});

describe("one app", () => {
  it("asks for the accounts on the item when it is on in none, and saves those picked", async () => {
    fixture.bot = { ...fixture.bot, connectorScopes: { apps: { slack: "read" }, accounts: { slack: [] } } };
    await draw();
    const slack = row("app/slack"), use = button("Use these accounts", slack)!;
    expect(slack.textContent).toContain("nobody picked the accounts");
    expect(use.disabled).toBe(true);
    await press(slack.querySelectorAll<HTMLElement>("input[type=checkbox]")[1]);
    await press(button("Use these accounts", row("app/slack")));
    expect(wrote().at(-1)!.body).toEqual({ connectorScopes: { apps: { slack: "read" }, accounts: { slack: ["ca_2"] } } });
  });

  it("says of an item only the last thing done to it", async () => {
    fixture.bot = { ...fixture.bot, connectorScopes: { apps: { slack: "read" }, accounts: { slack: [] } } };
    await draw();
    await press(row("app/slack").querySelector<HTMLElement>("input[type=checkbox]"));
    await press(button("Use these accounts", row("app/slack")));
    const notices = () => [...row("app/slack").querySelectorAll("[data-studio-field-notice]")].map((one) => one.firstElementChild!.textContent);
    expect(notices()).toEqual(["Slack: changed for this bot"]);
    await press(toggle("app/slack"));
    expect(notices()).toEqual(["Blocked on this bot: Slack"]);
  });

  it("limits one app to reading without taking the others from a bot nobody limited", async () => {
    services = { ...services, gmail: { connected: true, accounts: [account("ca_9", "Geral")] } };
    await draw();
    await press(button("Slack", row("app/slack")));
    const modal = document.querySelector("[data-studio-modal]")!;
    expect(button("Off", modal)).toBeUndefined();
    await press(button("Read", modal));
    expect(wrote().at(-1)!.body).toEqual({ connectorScopes: { apps: { gmail: "write", slack: "read" } } });
    expect(modal.textContent).toContain("Slack: changed for this bot");
  });

  it("limits it to some accounts, and finds its tools by a search", async () => {
    fixture.bot = { ...fixture.bot, connectorScopes: { apps: { slack: "write" } } };
    await draw();
    await press(button("Slack", row("app/slack")));
    const modal = document.querySelector("[data-studio-modal]")!;
    await press(modal.querySelector<HTMLElement>("fieldset input"));
    expect(wrote().at(-1)!.body).toEqual({ connectorScopes: { apps: { slack: "write" }, accounts: { slack: ["ca_2"] } } });
    const search = modal.querySelector<HTMLInputElement>("input[aria-label*=earch]")!;
    await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(search, "every channel"); search.dispatchEvent(new Event("input", { bubbles: true })); });
    expect(modal.textContent).toContain("SLACK_LIST_CHANNELS");
    expect(modal.textContent).not.toContain("SLACK_SEND_MESSAGE");
  });

  it("keeps the level and says why when the server refuses", async () => {
    refuse = "forbidden here";
    await draw();
    await press(button("Slack", row("app/slack")));
    const modal = document.querySelector("[data-studio-modal]")!;
    await press(button("Read", modal));
    expect(modal.querySelector("[role=alert]")!.textContent).toContain("forbidden here");
    expect(button("Read & write", modal)!.getAttribute("aria-pressed")).toBe("true");
  });

  it("starts no list of apps for who is not told which there are", async () => {
    fixture.manages = false; services = {};
    await draw();
    await press(button("Slack", row("app/slack")));
    const modal = document.querySelector("[data-studio-modal]")!;
    expect(button("Read", modal)).toBeUndefined();
    expect(modal.textContent).toContain("You don't manage this organization's apps");
  });
});

it("asks again when a turn of the bot ends, as an app may have lost its connection in it", async () => {
  fixture.bot = { ...fixture.bot, busy: true };
  await draw();
  const asked = () => calls.filter(({ path }) => path === "/api/connectors/connected").length, before = asked();
  services = {};
  fixture.bot = { ...fixture.bot, busy: false };
  items = [item("mcp", "estoque")];
  await draw();
  expect(asked()).toBe(before + 1);
  expect(reload).toHaveBeenCalledTimes(1);
  expect(row("app/slack")).toBeNull();
});
