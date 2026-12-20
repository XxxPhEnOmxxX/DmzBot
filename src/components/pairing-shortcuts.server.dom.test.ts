// @vitest-environment happy-dom
// Who sees a way to Devices outside its own page: the account menu's row and the Overview's row follow the identity
// (local: always; server: only with server.manage). Neither says anything of phones.
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { setLocale } from "@/lib/i18n";
import { initialState, StoreContext } from "@/state/store";
import type { Permission } from "../../shared/identity/permissions";
import { OverviewPage } from "./settings/pages/OverviewPage";
import { fullContext, type SettingsContext } from "./settings/settings-index";
import { SettingsShellContext, type SettingsShell } from "./settings/settings-shell";
import { SidebarProfileMenu } from "./SidebarProfileMenu";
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

const openMenu = async () => {
  await render(createElement(StoreContext.Provider, { value: { state: { ...initialState, bots: [] as never }, dispatch: vi.fn() } as never }, createElement(SidebarProfileMenu)));
  const trigger = $("button");
  expect(trigger).not.toBeNull();
  await act(async () => { (trigger as HTMLElement).click(); });
  return document.querySelector("[data-menu-key='phone-devices']");
};

describe("the account menu's Devices row", () => {
  it("is there in the local mode, plain", async () => {
    const row = await openMenu();
    expect(row?.textContent).toBe("Devices");
  });

  it("is there in server mode for who manages the server, plain", async () => {
    serverAs("server.manage");
    expect((await openMenu())?.textContent).toBe("Devices");
  });

  it("is not there in server mode for who has no Devices page", async () => {
    serverAs("providers.manage");
    expect(await openMenu()).toBeNull();
  });
});

const shellWith = (ctx: SettingsContext, child: ReactNode) => {
  const shell: SettingsShell = { ctx, place: { name: "Acme", kind: "server", color: null, named: true }, page: "overview", anchor: null, go: vi.fn() };
  const state = { ...initialState, bots: [] as never };
  return createElement(StoreContext.Provider, { value: { state, dispatch: vi.fn() } as never },
    createElement(SettingsShellContext.Provider, { value: shell }, child));
};

describe("the Overview's Devices row", () => {
  const overview = (ctx: SettingsContext) => shellWith(ctx, createElement(OverviewPage));
  const server = (...permissions: Permission[]) =>
    fullContext({ desktop: false, here: false, identity: true, admin: false, can: (p) => permissions.includes(p) });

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

  it("is plain in the local mode too", async () => {
    await render(overview(fullContext({ desktop: false, here: false })));
    expect($("[data-glance='devices']")?.textContent).toBe("Devices");
  });
});
