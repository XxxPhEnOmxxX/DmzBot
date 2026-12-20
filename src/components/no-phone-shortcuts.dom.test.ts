// @vitest-environment happy-dom
// 2026-12-14-26, 7-C2b: nothing outside Settings offers to pair a phone, whatever the identity says, and a first
// paint (`loading`) or a local reading must not flash a phone shortcut before the server answers. The shortcuts
// are gone; this file keeps them gone: the sidebar's phone button, the setup step and chip, the account menu's
// "Connect your phone" and phone subtitle, the Overview's Devices value.
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { introChips, setupSteps } from "@/lib/default-bot";
import { setLocale } from "@/lib/i18n";
import { initialState, StoreContext } from "@/state/store";
import type { Permission } from "../../shared/identity/permissions";
import { HelperSetup } from "./HelperSetup";
import { OverviewPage } from "./settings/pages/OverviewPage";
import { fullContext, type SettingsContext } from "./settings/settings-index";
import { SettingsShellContext, type SettingsShell } from "./settings/settings-shell";
import { SidebarFooter } from "./SidebarFooter";

const identity = vi.hoisted(() => ({ state: { status: "local" } as unknown }));
vi.mock("@/identity/use-identity", () => ({ useIdentity: () => identity.state, currentIdentity: () => identity.state }));
vi.mock("@/lib/session", async (original) => ({ ...await original<typeof import("@/lib/session")>(), readSessionState: async () => ({ kind: "loopback" }) }));
vi.mock("@/lib/interface-mode", async (original) => ({ ...await original<typeof import("@/lib/interface-mode")>(), useAdvancedMode: () => true }));
vi.mock("./DesktopCapabilities", () => ({ useDesktopCapabilities: () => ({ capabilities: {} }), windowFramed: () => false }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Case = { name: string; state: unknown; manage: boolean };
const CASES: Case[] = [
  { name: "loading", state: { status: "loading" }, manage: false },
  { name: "local", state: { status: "local" }, manage: false },
  { name: "server with server.manage", state: { status: "server", me: { permissions: ["server.manage"] } }, manage: true },
  { name: "server without it", state: { status: "server", me: { permissions: [] } }, manage: false },
];

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  setLocale("en");
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({})));
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

const render = async (node: ReactNode, state: Record<string, unknown> = {}) => {
  const value = { state: { ...initialState, bots: [], instances: [], ...state }, dispatch: vi.fn() } as never;
  act(() => root.render(createElement(StoreContext.Provider, { value }, node)));
  for (let i = 0; i < 8; i++) await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
};
const $ = (selector: string) => host.querySelector<HTMLElement>(selector);

describe.each(CASES)("with the identity $name", ({ state, manage }) => {
  beforeEach(() => { identity.state = state; });

  it("has no phone button in the sidebar's icon footer", async () => {
    await render(createElement(SidebarFooter, { density: "icons", toolsCollapsed: false }));
    expect($("[data-sidebar-footer], [data-sidebar-profile], button")).not.toBeNull();
    expect($("[data-phone-status]")).toBeNull();
  });

  it("has no phone step under DmzBot's intro on a new install", async () => {
    await render(createElement(HelperSetup));
    expect($("[data-helper-setup]")).not.toBeNull();
    expect($("[data-helper-step=ai]")).not.toBeNull();
    expect($("[data-helper-step=phone]")).toBeNull();
  });

  it("has no Connect your phone in the account menu, and Devices says nothing of phones", async () => {
    const { SidebarProfileMenu } = await import("./SidebarProfileMenu");
    await render(createElement(SidebarProfileMenu));
    const trigger = host.querySelector<HTMLElement>("button");
    expect(trigger).not.toBeNull();
    await act(async () => { trigger!.click(); });
    expect(document.querySelector("[data-menu-key='connect-phone']")).toBeNull();
    expect(document.body.textContent).not.toMatch(/connect your phone/i);
    const devices = document.querySelector("[data-menu-key='phone-devices']");
    if (manage) {
      expect(devices).not.toBeNull();
      expect(devices!.textContent).not.toMatch(/phone|set up|paired/i);
    }
    if (state && (state as { status: string }).status === "server" && !manage) expect(devices).toBeNull();
  });
});

describe("the setup facts", () => {
  const facts = { aiReady: false, ownBots: 0, onCloud: false, remote: false };

  it("never name the phone, with no `server` fact to say where", () => {
    expect(setupSteps(facts)).toEqual(["ai", "bots", "apps"]);
    expect(introChips({ ...facts, appsConnected: false, phonePaired: undefined } as never)).not.toContain("phone");
    expect(introChips({ ...facts, aiReady: true } as never)).not.toContain("phone");
  });
});

describe.each(CASES)("the Overview's Devices row with the identity $name", ({ state }) => {
  const shell = (ctx: SettingsContext): SettingsShell =>
    ({ ctx, place: { name: "Acme", kind: "server", color: null, named: true }, page: "overview", anchor: null, go: vi.fn() });

  it("says nothing of phones", async () => {
    identity.state = state;
    const permissions: Permission[] = ["server.manage"];
    const ctx = fullContext({ desktop: false, here: false, identity: (state as { status: string }).status === "server", admin: false, can: (p) => permissions.includes(p) });
    await render(createElement(SettingsShellContext.Provider, { value: shell(ctx) }, createElement(OverviewPage)));
    const row = $("[data-glance='devices']");
    expect(row).not.toBeNull();
    expect(row!.textContent).toBe("Devices");
  });
});
