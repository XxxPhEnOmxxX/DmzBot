// @vitest-environment happy-dom
// Server mode pairs no phone, so nothing outside Settings offers to: the account menu, the sidebar's phone button, the
// setup chips, a bot card's button, the way to another place's phones and the Overview's Devices row.
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { introChips, setupSteps } from "@/lib/default-bot";
import { setLocale } from "@/lib/i18n";
import { BotEditorStore, initialState, StoreContext, type Message, type useStore } from "@/state/store";
import type { Permission } from "../../shared/identity/permissions";
import { parseWidgetInput, type WidgetRoot } from "../../shared/widget";
import { OtherPlacesSection } from "./devices/PhoneSections";
import { OverviewPage } from "./settings/pages/OverviewPage";
import { fullContext, type SettingsContext } from "./settings/settings-index";
import { SettingsShellContext, type SettingsShell } from "./settings/settings-shell";
import { SidebarPhoneButton } from "./SidebarPhoneButton";
import { accountDeviceRows } from "./SidebarProfileMenu";
import { WidgetMessage } from "./widget/WidgetMessage";

const identity = vi.hoisted(() => ({ state: { status: "local" } as unknown }));
vi.mock("@/identity/use-identity", () => ({ useIdentity: () => identity.state, currentIdentity: () => identity.state }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const local = () => { identity.state = { status: "local" }; };
const serverAs = (...permissions: Permission[]) => { identity.state = { status: "server", me: { permissions } }; };

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  setLocale("en");
  local();
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({})));
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  delete (window as unknown as { ogb?: unknown }).ogb;
  vi.unstubAllGlobals();
});

const render = async (node: ReactNode) => {
  act(() => root.render(node));
  for (let i = 0; i < 8; i++) await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
};
const $ = (selector: string) => host.querySelector(selector);

describe("the account menu", () => {
  const rows = (server: boolean, devices: boolean) =>
    accountDeviceRows({ kind: "none" }, "Acme", { server, devices }, { open: () => {}, pairNow: () => {} });

  it("keeps both rows in the local mode", () => {
    expect(rows(false, true).phone?.subtitle).toBeTruthy();
    expect(rows(false, true).connectPhone?.key).toBe("connect-phone");
  });

  it("has no Connect your phone in server mode, and Devices says nothing of phones", () => {
    const shown = rows(true, true);
    expect(shown.connectPhone).toBeNull();
    expect(shown.phone?.key).toBe("phone-devices");
    expect(shown.phone?.subtitle).toBeUndefined();
  });

  it("has no Devices row for who has no Devices page", () => {
    expect(rows(true, false)).toEqual({ phone: null, connectPhone: null });
  });
});

describe("the setup chips", () => {
  const facts = { aiReady: true, ownBots: 0, onCloud: false, remote: false };

  it("offer the phone in the local mode only", () => {
    expect(setupSteps(facts)).toContain("phone");
    expect(introChips(facts)).toContain("phone");
    expect(setupSteps({ ...facts, server: true })).not.toContain("phone");
    expect(introChips({ ...facts, server: true })).not.toContain("phone");
  });
});

describe("the sidebar's phone button", () => {
  const button = () => createElement(SidebarPhoneButton, { density: "icons" as const, onOpen: () => {} });

  it("is there in the local mode", async () => {
    await render(button());
    expect($("[data-phone-status]")).not.toBeNull();
  });

  it("is not there in server mode", async () => {
    serverAs("server.manage");
    await render(button());
    expect($("[data-phone-status]")).toBeNull();
  });
});

describe("a bot card's button that opens phone pairing", () => {
  const parsed = parseWidgetInput({ type: "Card", title: "Phone", children: [{ type: "Button", label: "Pair my phone", onClickAction: { type: "open_phone_pairing" } }] });
  if (!parsed.ok) throw new Error(parsed.error);
  const card: WidgetRoot = parsed.value;
  const store = { state: {}, dispatch: vi.fn(), flushBotPatches: vi.fn() } as unknown as ReturnType<typeof useStore>;
  const message: Message = { id: "w1", role: "bot", kind: "widget", at: 1, text: "fallback", widget: { v: 1, root: card } };
  const widget = () => createElement(BotEditorStore, { value: store, children: createElement(WidgetMessage, { botId: "scout", threadId: "t1", message }) });

  it("is there in the local mode", async () => {
    await render(widget());
    expect(host.textContent).toContain("Pair my phone");
  });

  it("is not there in server mode", async () => {
    serverAs("server.manage");
    await render(widget());
    expect(host.textContent).not.toContain("Pair my phone");
  });
});

const shellWith = (ctx: SettingsContext, child: ReactNode) => {
  const shell: SettingsShell = { ctx, place: { name: "Acme", kind: "server", color: null, named: true }, page: "overview", anchor: null, go: vi.fn() };
  const state = { ...initialState, bots: [] as never };
  return createElement(StoreContext.Provider, { value: { state, dispatch: vi.fn() } as never },
    createElement(SettingsShellContext.Provider, { value: shell }, child));
};

describe("the way to another place's phones", () => {
  beforeEach(() => {
    (window as unknown as { ogb: unknown }).ogb = { environments: { switch: vi.fn(), state: async () => ({ activeId: "a",
      environments: [{ id: "a", name: "Here", kind: "remote" }, { id: "b", name: "Home", kind: "local" }] }) } };
  });
  const section = (identityOn: boolean) => shellWith(fullContext({ identity: identityOn }), createElement(OtherPlacesSection, { devices: [] }));

  it("is there in the local mode", async () => {
    await render(section(false));
    expect($("[data-other-place='b']")).not.toBeNull();
  });

  it("is not there in server mode", async () => {
    await render(section(true));
    expect($("[data-other-place]")).toBeNull();
  });
});

describe("the Overview's Devices row", () => {
  const overview = (ctx: SettingsContext) => shellWith(ctx, createElement(OverviewPage));
  const server = (...permissions: Permission[]) =>
    fullContext({ desktop: false, here: false, identity: true, can: (p) => permissions.includes(p) });

  it("is not there for who has no Devices page", async () => {
    await render(overview(server("providers.manage")));
    expect($("[data-glance='ai']")).not.toBeNull();
    expect($("[data-glance='devices']")).toBeNull();
  });

  it("says nothing of phones for who has one", async () => {
    await render(overview(server("server.manage")));
    expect($("[data-glance='devices']")?.textContent).toBe("Devices");
  });

  it("has the AI row only for who has the AI page, with its count", async () => {
    await render(overview(server("server.manage")));
    expect($("[data-glance='ai']")).toBeNull();
    await render(overview(server("providers.manage")));
    expect($("[data-glance='ai']")?.textContent).not.toContain("admin");
  });

  it("keeps the phone line in the local mode", async () => {
    serverAs("server.manage");
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ kind: "session", id: "s", label: "Mac", expiresAt: 0 })));
    await render(overview(fullContext({ desktop: false, here: false })));
    expect($("[data-glance='devices']")?.textContent).toContain("Not set up");
  });
});
