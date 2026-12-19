// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CompanionState } from "@/lib/companion-types";
import { setLocale } from "@/lib/i18n";
import { forgetSharedSession } from "@/lib/session-reuse";
import { initialState, StoreContext } from "@/state/store";
import { fullContext } from "../settings/settings-index";
import { SettingsShellContext, type SettingsShell } from "../settings/settings-shell";
import { DevicesPage } from "../settings/pages/DevicesPage";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const NOW = Date.now();
const off = { on: false, since: null };

let host: HTMLDivElement;
let root: Root;

const settle = async () => { for (let i = 0; i < 12; i++) await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); }); };
const $ = <T extends Element = HTMLElement>(selector: string) => document.body.querySelector<T & HTMLElement>(selector);
const click = async (selector: string) => { await act(async () => $(selector)!.click()); await settle(); };

beforeEach(() => {
  setLocale("en");
  forgetSharedSession();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  document.body.innerHTML = "";
  delete (window as unknown as { ogb?: unknown }).ogb;
  vi.unstubAllGlobals();
});

function setupDevicesWorld(opts: {
  probeTailscale?: () => Promise<{ state: "ready" | "not-installed"; name?: string | null; https?: boolean }>;
  tailscalePeers?: () => Promise<{ tailnet: { name: string | null; magicDnsSuffix: string | null } | null; peers: Array<{ id: string; hostName: string; dnsName: string | null; addresses: string[]; os: string | null; online: boolean }> }>;
  probe?: (address: string, code: string) => Promise<unknown>;
  placeMove?: Record<string, unknown>;
  homeOffers?: string[];
  bots?: Array<Record<string, unknown>>;
} = {}) {
  const companion: CompanionState = {
    enabled: true, keepAwake: false, port: 8810, pairing: null,
    devices: [], connectedDeviceIds: [],
    routes: { wifi: { on: true, since: NOW }, tailscale: off },
  };
  const bridge = {
    state: vi.fn(async () => companion),
    start: vi.fn(async () => companion),
    stop: vi.fn(async () => companion),
    keepAwake: vi.fn(async () => companion),
    refreshTailscale: vi.fn(async () => companion),
    ...(opts.probeTailscale ? { probeTailscale: vi.fn(opts.probeTailscale) } : {}),
    pairing: vi.fn(async () => companion),
    cloudDesktop: vi.fn(async () => companion),
    browserControl: vi.fn(async () => companion),
    routes: vi.fn(async () => companion),
    setRoute: vi.fn(async () => companion),
    setTailscale: vi.fn(async () => companion),
    setTailscaleComputers: vi.fn(async () => companion),
    revoke: vi.fn(async () => companion),
  };
  const saved = [
    { id: "local", kind: "local", name: "This computer" },
    { id: "s12345678", kind: "remote", name: "Studio Mac mini", origin: "https://studio.tail1.ts.net" },
  ];
  const environments = {
    state: vi.fn(async () => ({ localOrigin: "http://127.0.0.1:8799", remote: false, packaged: true, activeId: "local", environments: saved })),
    status: vi.fn(async () => [{ id: "s12345678", state: "connected", since: NOW, version: "0.1.200", behind: false }]),
    switch: vi.fn(async () => {}),
    forget: vi.fn(async () => {}),
    retry: vi.fn(async () => {}),
  };
  const workspaces = {
    probe: vi.fn(opts.probe ?? (async () => ({ outcome: "problem", problem: "unreachable", host: "" }))),
    add: vi.fn(async () => ({ outcome: "connected" })),
    ...(opts.tailscalePeers ? { tailscalePeers: vi.fn(opts.tailscalePeers) } : {}),
    ...(opts.homeOffers ? { homeOffers: vi.fn(async () => opts.homeOffers) } : {}),
  };
  (window as unknown as { ogb: unknown }).ogb = {
    platform: "darwin",
    app: { version: "0.1.200" },
    companion: bridge,
    environments,
    workspaces,
    ...(opts.placeMove ? { placeMove: opts.placeMove } : {}),
  };
  vi.stubGlobal("fetch", vi.fn(async (input: string) => {
    const path = new URL(input, "http://127.0.0.1").pathname;
    if (path === "/api/auth/session") return Response.json({ kind: "loopback", trust: "owner" });
    if (path === "/api/auth/sessions") return Response.json({ sessions: [], current: null });
    if (path === "/api/auth/pairing") return Response.json({ pairings: [] });
    if (path === "/api/phones") return Response.json({ phones: [] });
    if (path === "/api/computers/bots") return Response.json({ now: NOW, rows: [] });
    if (path === "/api/config") return Response.json({ membership: { authority: "local", pairingCodes: true } });
    return Response.json({});
  }));

  const shell: SettingsShell = {
    ctx: fullContext({ here: true }),
    place: { kind: "computer", name: "This computer", color: null, named: false },
    page: "devices",
    anchor: null,
    go: vi.fn(),
    narrow: false,
  };
  const bots = (opts.bots ?? []) as unknown as typeof initialState.bots;
  const storeState = { ...initialState, bots, config: { profile: { email: "ada@example.com" }, managedPolicy: null } as unknown as typeof initialState.config };
  const storeValue = { state: storeState, dispatch: vi.fn(), flushBotPatches: vi.fn(), refreshInstances: vi.fn(async () => {}), refreshModels: vi.fn(async () => {}) };
  const render = async () => {
    await act(async () => root.render(createElement(StoreContext.Provider, { value: storeValue },
      createElement(SettingsShellContext.Provider, { value: shell }, createElement(DevicesPage)))));
    await settle();
  };
  return { bridge, workspaces, render };
}

describe("Clean Devices UX", () => {
  it("passively detects a running Tailscale on open without enabling any route", async () => {
    const { bridge, render } = setupDevicesWorld({
      probeTailscale: async () => ({ state: "ready", name: "ada-mac.tail1.ts.net", https: true }),
    });
    await render();
    expect(bridge.probeTailscale).toHaveBeenCalledOnce();
    expect(bridge.setTailscaleComputers).not.toHaveBeenCalled();
    expect(bridge.refreshTailscale).not.toHaveBeenCalled();

    await click("[data-devices-tab=this-computer]");
    expect($("[data-network-state]")?.getAttribute("data-network-state")).toBe("ready");
    expect($("[data-network-line]")?.textContent).toContain("Tailscale is running as ada‑mac");
    expect($("[data-network-share]")?.getAttribute("aria-checked")).toBe("false");
  });
});
