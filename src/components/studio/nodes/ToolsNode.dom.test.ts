// @vitest-environment happy-dom
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLocale, t } from "@/lib/i18n";
import { resetGrants } from "@/lib/resource-grants";
import type { StudioAction, StudioItem, StudioNode, StudioView } from "../../../../shared/studio";

const fixture = vi.hoisted(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  return { bot: {} as Record<string, unknown>, manages: true, mine: false, configured: true, dispatch: (_action: unknown) => {} };
});
vi.mock("@/state/store-select", async (original) => ({ ...await original<typeof import("@/state/store-select")>(), useStoreDispatch: () => fixture.dispatch,
  useStoreSelector: (pick: (state: unknown) => unknown) => pick({ bots: [fixture.bot], routines: [], config: { composio: { configured: fixture.configured } }, instances: [{ instanceId: "claude", capabilities: { composioMcp: true } }] }) }));
vi.mock("@/lib/use-permission", async (original) => ({ ...await original<typeof import("@/lib/use-permission")>(), useCan: () => fixture.manages }));
vi.mock("@/state/team-people", async (original) => ({ ...await original<typeof import("@/state/team-people")>(), useYourBot: () => fixture.mine }));

import { forgetConnectedApps } from "@/lib/connected-apps";
import { CONFIG_MATRIX, PROFILES } from "@/testing/bot-config-matrix";
import { GiveContext, type Give } from "../open/give";
import { ToolsNode } from "./ToolsNode";

const may = (op: string): StudioAction[] => [{ op, allowed: true }];
const item = (family: "mcp" | "app", name: string, more: Partial<StudioItem> = {}): StudioItem =>
  ({ id: `bot:led/${family}/${name}`, holder: "bot:led", family, name, meaning: "granted", origin: { kind: "inherited", from: "unit:buy" }, can: may(family === "mcp" ? "set_bot_servers" : "set_bot_app"), ...more });
const account = (id: string, alias: string) => ({ id, alias, status: "ACTIVE" });
const OFF = { origin: { kind: "blocked" as const, from: "unit:buy" } };

let gives: Give | null, host: HTMLDivElement, root: Root, items: StudioItem[], unavailable: string[], has: StudioNode["has"], stale: boolean, services: Record<string, unknown>, servers: unknown[], released: { mcp: unknown[]; apps: unknown[] }, personApps: string[], email: unknown;
let calls: { method: string; path: string; body?: any }[], reload: ReturnType<typeof vi.fn<() => void>>, refuse: string | null;

const settle = () => act(async () => { for (let turn = 0; turn < 60; turn += 1) await Promise.resolve(); await new Promise((go) => setTimeout(go, 0)); });
const draw = async () => {
  const view: StudioView = { version: "1", root: "company", places: [], links: [], unavailable, items, nodes: [{ id: "bot:led", kind: "bot", name: "Cotações", can: [], ...(has && { has }) }, { id: "unit:buy", kind: "unit", name: "Compras", can: [] }] };
  await act(async () => root.render(h(GiveContext.Provider, { value: gives }, h(ToolsNode, { bot: "bot:led", view, hold: () => () => {}, stale, reload }))));
  await settle();
};
const row = (id: string) => host.querySelector<HTMLElement>(`[data-studio-item="bot:led/${id}"]`)!;
const toggle = (id: string) => row(id).querySelector<HTMLButtonElement>("[role=switch]");
const button = (name: string, where: ParentNode = document) => [...where.querySelectorAll<HTMLButtonElement>("button")].find((one) => (one.getAttribute("aria-label") ?? one.textContent) === name);
const press = async (what: HTMLElement | null | undefined) => { await act(async () => what!.click()); await settle(); };
const wrote = () => calls.filter(({ method }) => method !== "GET");

beforeEach(() => {
  setLocale("en");
  gives = null;
  resetGrants(); forgetConnectedApps();
  fixture.manages = true; fixture.mine = false; fixture.configured = true;
  fixture.dispatch = vi.fn();
  fixture.bot = { id: "led", name: "Cotações", threadId: "t1", modelSelection: { instanceId: "claude", model: "m" }, tasks: [], messages: [] };
  items = [item("mcp", "estoque"), item("app", "slack")];
  unavailable = []; has = undefined; stale = false; services = { slack: { connected: true, accounts: [account("ca_1", "Vendas"), account("ca_2", "Compras")] } };
  servers = [{ name: "estoque", enabled: true }]; released = { mcp: [], apps: [] }; email = {}; personApps = []; calls = []; refuse = null;
  reload = vi.fn<() => void>();
  vi.stubGlobal("fetch", vi.fn(async (path: string, init?: RequestInit) => {
    const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
    const method = init?.method ?? "GET", body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ method, path, ...(body ? { body } : {}) });
    if (!fixture.manages && /^\/api\/(connectors|mcp\/servers)/.test(path)) return reply({ error: "forbidden: your profile does not include connectors.manage" }, 403);
    if (path === "/api/connectors/connected") return reply({ configured: true, services, personApps });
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

  it("leaves a server out by the Studio's operation, and asks to give it back with the same one reversed", async () => {
    await draw();
    await press(toggle("mcp/estoque"));
    expect(wrote()).toEqual([{ method: "POST", path: "/api/studio/apply", body: { operations: [{ op: "set_bot_servers", bot: "led", server: "estoque", blocked: true }] } }]);
    items = [item("mcp", "estoque", OFF), item("app", "slack")];
    await draw();
    calls = [];
    await press(toggle("mcp/estoque"));
    expect(wrote()).toEqual([{ method: "POST", path: "/api/studio/preview", body: expect.objectContaining({ operations: [{ op: "set_bot_servers", bot: "led", server: "estoque", blocked: false }] }) }]);
  });

  it("says a server is off for this bot, since it doesn't start for them", async () => {
    servers = [{ name: "estoque", enabled: true, offFor: ["led"] }];
    await draw();
    expect(row("mcp/estoque").textContent).toContain("Off for Cotações, because it doesn't start for them.");
    expect(toggle("mcp/estoque")).not.toBeNull();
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

  it("says when the bot's model cannot use connected apps", async () => {
    await draw();
    expect(host.textContent).not.toContain("This model cannot use connected apps");
    fixture.bot = { ...fixture.bot, modelSelection: { instanceId: "other", model: "m" } };
    await draw();
    expect(host.textContent).toContain("This model cannot use connected apps");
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
    await press(button("Connect an app…"));
    expect(fixture.dispatch).toHaveBeenLastCalledWith(expect.objectContaining({ type: "togglePlugins", open: true, surface: "apps" }));
    await press(button("Add an MCP server…"));
    expect(fixture.dispatch).toHaveBeenLastCalledWith({ type: "togglePlugins", open: true, surface: "mcp" });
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

  it("says why the bot is left without an app whose account was signed in again, and lets another be picked at the same level", async () => {
    fixture.bot = { ...fixture.bot, connectorScopes: { apps: { slack: "read" }, accounts: { slack: ["ca_old"] } } };
    await draw();
    const slack = row("app/slack");
    expect(slack.textContent).toContain("Cotações can't use this app now");
    expect(slack.textContent).not.toContain("ca_old");
    await press(slack.querySelectorAll<HTMLElement>("input[type=checkbox]")[0]);
    await press(button("Use these accounts", row("app/slack")));
    expect(wrote().at(-1)!.body).toEqual({ connectorScopes: { apps: { slack: "read" }, accounts: { slack: ["ca_1"] } } });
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

describe("a first limit, with apps each person connects for themselves", () => {
  const PERSONS = { gmail: "write", outlook: "write" };
  const openSlack = async () => { await draw(); await press(button("Slack", row("app/slack"))); return document.querySelector<HTMLElement>("[data-studio-modal]")!; };

  it("takes none of them from the bot, in the levels or in the tools, for who manages connections", async () => {
    personApps = ["gmail", "outlook"];
    const modal = await openSlack();
    await press(button("Read", modal));
    expect(wrote().at(-1)!.body.connectorScopes.apps).toEqual({ slack: "read", ...PERSONS });
    await press(button(t("botAccess.grants.allTools"), modal));
    expect(Object.keys(wrote().at(-1)!.body.connectorTools).toSorted()).toEqual(["gmail", "outlook", "slack"]);
  });

  it("leaves them to the server for who only gives less, who is not told their names", async () => {
    fixture.manages = false;
    released = { mcp: [], apps: [{ slug: "slack", released: true, on: true, level: "write", accounts: [] }] };
    await press(button("Read", await openSlack()));
    expect(wrote().at(-1)!.body).toEqual({ connectorScopes: { apps: { slack: "read", email: "write" } }, keepPersonApps: true });
  });
});

describe("who edits the bot and does not manage connections", () => {
  it("is not told to connect apps, which they cannot", async () => {
    const said = () => host.textContent!.includes("Connect apps in App Settings first");
    fixture.configured = false;
    await draw();
    expect(said()).toBe(false);
    fixture.manages = true;
    await draw();
    expect(said()).toBe(true);
  });

  const WHY = "Only who manages connections can do this", LESS = "You can switch off or limit things here. For more access, ask who manages connections.";
  const inUse = (slug: string, more: object = {}) => ({ slug, released: true, on: true, level: "write", everyAccount: true, accounts: [{ id: "ca_1", name: "Vendas" }, { id: "ca_2", name: "Compras" }], ...more });
  const openSlack = async () => { await draw(); await press(button("Slack", row("app/slack"))); return document.querySelector<HTMLElement>("[data-studio-modal]")!; };
  const boxes = (where: ParentNode) => [...where.querySelectorAll<HTMLInputElement>("input[type=checkbox]")];
  const sent = () => wrote().map(({ body }) => body);
  beforeEach(() => { fixture.manages = false; released = { mcp: [], apps: [inUse("slack"), inUse("gmail"), { slug: "notion", released: false, on: true, level: "write", accounts: [] }] }; });

  it("switches every app off only after being told who can switch them on, with no undo that would be refused", async () => {
    await draw();
    expect(host.textContent).toContain(LESS);
    await press(button("Allow this bot to use connected apps"));
    const asked = host.querySelector("[data-studio-inline-preview]")!;
    expect(asked.textContent).toContain("Only who manages connections can switch them on again.");
    expect(sent()).toEqual([]);
    await press(button("Apply", asked));
    expect(sent()).toEqual([{ composio: false }]);
    await draw();
    expect(button("Undo")).toBeUndefined();
    expect(button("Allow this bot to use connected apps")).toBeUndefined();
    expect(host.querySelector("[data-tools-apps]")!.textContent).toContain(`Off`);
    expect(host.querySelector("[data-tools-apps]")!.textContent).toContain(WHY);
  });

  it("is not offered every server", async () => {
    fixture.bot = { ...fixture.bot, mcpServers: ["estoque"] };
    await draw();
    expect(host.textContent).toContain("Uses only the MCP servers picked for it");
    expect(button("Use all")).toBeUndefined();
  });

  it("switches the email off, and reads why it stays off", async () => {
    email = { state: "connected" };
    await draw();
    expect(toggle("app/email")).not.toBeNull();
    fixture.bot = { ...fixture.bot, connectorScopes: { apps: { slack: "write" } } };
    await draw();
    expect(toggle("app/email")).toBeNull();
    expect(row("app/email").textContent).toContain(WHY);
  });

  it("is not asked for the accounts of an app that is on in none", async () => {
    fixture.manages = true;
    fixture.bot = { ...fixture.bot, connectorScopes: { apps: { slack: "read" }, accounts: { slack: [] } } };
    await draw();
    fixture.manages = false;
    await draw();
    expect(row("app/slack").textContent).toContain("nobody picked the accounts");
    expect(button("Use these accounts")).toBeUndefined();
  });

  it("takes an app to only reading, keeping every other one, and not back", async () => {
    const modal = await openSlack();
    expect(modal.textContent).toContain(LESS);
    expect(button("Read & write", modal)!.disabled).toBe(false);
    await press(button("Read", modal));
    expect(sent()).toEqual([{ connectorScopes: { apps: { gmail: "write", notion: "write", email: "write", slack: "read" } }, keepPersonApps: true }]);
    await draw();
    expect(button("Undo", modal)).toBeUndefined();
    expect(button("Read & write", modal)!.disabled).toBe(true);
    await press(button("Read & write", modal));
    expect(sent()).toHaveLength(1);
  });

  it("takes accounts away, never the last, and gives none back", async () => {
    fixture.bot = { ...fixture.bot, connectorScopes: { apps: { slack: "write" } } };
    const modal = await openSlack();
    expect(modal.querySelector("fieldset")!.textContent).toContain("Vendas");
    await press(boxes(modal)[0]);
    expect(sent()).toEqual([{ connectorScopes: { apps: { slack: "write" }, accounts: { slack: ["ca_2"] } } }]);
    await draw();
    expect(boxes(modal).map(({ checked, disabled }) => [checked, disabled])).toEqual([[false, true], [true, true]]);
  });

  it("takes tools away of those picked, never the last, and asks for no list it is refused", async () => {
    fixture.bot = { ...fixture.bot, connectorTools: { gmail: { tools: "*" }, slack: { tools: ["SLACK_SEND_MESSAGE", "SLACK_LIST_CHANNELS"] } } };
    const modal = await openSlack(), tools = modal.querySelector("[data-tools-kept]")!;
    expect(tools.textContent).toContain("SLACK_LIST_CHANNELS");
    await press(boxes(tools)[0]);
    expect(sent()).toEqual([{ connectorTools: { gmail: { tools: "*" }, slack: { tools: ["SLACK_LIST_CHANNELS"] } } }]);
    await draw();
    expect(button("Undo", modal)).toBeUndefined();
    expect(boxes(modal.querySelector("[data-tools-kept]")!).map(({ checked, disabled }) => [checked, disabled])).toEqual([[true, true]]);
    expect(button("All tools", modal)).toBeUndefined();
    expect(calls.some(({ path }) => path === "/api/connectors/tools")).toBe(false);
  });

  it("limits the email only once the other apps are known, which would be lost", async () => {
    email = { state: "connected" }; released = { mcp: [], apps: [] };
    await draw();
    await press(button("Email", row("app/email")));
    expect(button("Read", document.querySelector("[data-studio-modal]")!)).toBeUndefined();
  });

  it("opens again what is of the person's own DmzBot", async () => {
    fixture.mine = true;
    fixture.bot = { ...fixture.bot, defaultBot: { person: "p_ana" }, composio: false, mcpServers: ["estoque"], connectorScopes: { apps: { slack: "read" } } };
    await draw();
    expect(host.textContent).not.toContain(LESS);
    expect(button("Use all")).toBeDefined();
    await press(button("Allow this bot to use connected apps"));
    expect(sent()).toEqual([{ composio: true }]);
    expect(button("Undo")).toBeDefined();
    const modal = await openSlack();
    await press(button("Read & write", modal));
    expect(sent().at(-1)).toEqual({ connectorScopes: { apps: { slack: "write" } } });
    expect(button("Undo", modal)).toBeDefined();
    expect(calls.some(({ path }) => path === "/api/connectors/tools")).toBe(false);
  });

  it("opens neither another bot of theirs nor the DmzBot of somebody else", async () => {
    for (const [mine, more] of [[true, {}], [false, { defaultBot: { person: "p_ana" } }]] as const) {
      fixture.mine = mine;
      fixture.bot = { ...fixture.bot, composio: false, defaultBot: undefined, ...more };
      await draw();
      expect(button("Allow this bot to use connected apps")).toBeUndefined();
    }
  });
});

it("gives who only sees the bot nothing to press, whatever else they manage", async () => {
  fixture.bot = { ...fixture.bot, yourAccess: "view", mcpServers: ["estoque"] };
  email = { state: "connected" };
  await draw();
  expect(button("Allow this bot to use connected apps")).toBeUndefined();
  expect(host.querySelector("[data-tools-apps]")!.textContent).toContain("You don't manage this bot");
  expect(toggle("app/email")).toBeNull();
  expect([button("Use all"), button("Slack", row("app/slack"))]).toEqual([undefined, undefined]);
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

describe("giving a tool to a group", () => {
  it("is offered under the rows the map lets this person give, apart from the switch, and opens its menu", async () => {
    const open = vi.fn<Give["open"]>();
    gives = { keyOf: (id) => (id === "bot:led/mcp/estoque" ? "company/bot:led/family/item" : undefined), open };
    await draw();
    const give = button("Give to…", row("mcp/estoque"))!;
    expect(row("mcp/estoque").dataset.studioTool).toBe("company/bot:led/family/item");
    // On a line of its own: a finger that misses it does not switch the tool.
    expect(toggle("mcp/estoque")!.parentElement!.contains(give)).toBe(false);
    await press(give);
    expect(open).toHaveBeenCalledExactlyOnceWith("company/bot:led/family/item", give);
    expect(button("Give to…", row("app/slack"))).toBeUndefined();
    expect(row("app/slack").dataset.studioTool).toBeUndefined();
    gives = null;
    await draw();
    expect(button("Give to…")).toBeUndefined();
  });
});

it("offers to connect an app and add a server only to the profiles that hold connectors.manage", async () => {
  for (const id of ["access.mcp-add", "access.app-release"]) expect(CONFIG_MATRIX.find((one) => one.id === id)!.needs, id).toBe("connectors.manage");
  for (const who of PROFILES) {
    const holds = who === "connectors" || who === "manager";
    fixture.manages = holds;
    await act(async () => root.render(null));
    await draw();
    expect([button("Connect an app…", host) !== undefined, button("Add an MCP server…", host) !== undefined], `access.mcp-add ${who}`).toEqual([holds, holds]);
  }
});
