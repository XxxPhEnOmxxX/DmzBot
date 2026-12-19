// @vitest-environment happy-dom
// The Devices page on a server in server mode: pairing, lent computers and Cloud phones are off there, so the page
// offers none of them and never asks for their routes. The session list and its removal stay.
import { act, createElement, useState, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLocale, t } from "@/lib/i18n";
import { takePhonePairingRequest, takePairOnOpen } from "@/lib/phone-pairing";
import { askServerSetup, takeServerSetup } from "@/lib/server-setup-request";
import { forgetSharedSession } from "@/lib/session-reuse";
import { initialState, StoreContext } from "@/state/store";
import type { Permission } from "../../../../shared/identity/permissions";
import { fullContext, searchSettings } from "../settings-index";
import { SettingsShellContext, type SettingsShell } from "../settings-shell";
import { DevicesPage } from "./DevicesPage";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const NOW = Date.now();

let host: HTMLDivElement;
let root: Root;
let requests: string[];
let scopes: string[];
let sessions: Array<Record<string, unknown>>;

const phone = { id: "s-phone", label: "Ada’s iPhone", scopes: ["client"], lastSeenAt: NOW, platform: "ios" };

beforeEach(() => {
  setLocale("en");
  forgetSharedSession();
  requests = [];
  sessions = [phone];
  scopes = ["admin", "client"];
  vi.stubGlobal("fetch", vi.fn(async (input: string, init?: RequestInit) => {
    const path = new URL(input, "http://127.0.0.1").pathname;
    requests.push(`${init?.method ?? "GET"} ${path}`);
    if (path === "/api/auth/session") return Response.json({ kind: "session", id: "me", scopes, label: "ada@example.test" });
    if (path === "/api/auth/sessions") return Response.json({ sessions, current: null });
    if (path.startsWith("/api/auth/sessions/")) { sessions = []; return Response.json({}); }
    if (path === "/api/computers/bots") return Response.json({ now: NOW, rows: [] });
    if (path === "/api/config") return Response.json({ membership: { authority: "local", pairingCodes: true } });
    return Response.json({ error: "no route" }, { status: 404 });
  }));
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

const settle = async () => { for (let i = 0; i < 12; i++) await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); }); };
const $ = <T extends Element = HTMLElement>(selector: string) => document.body.querySelector<T & HTMLElement>(selector);
const click = async (selector: string) => { await act(async () => $(selector)!.click()); await settle(); };

const held = (...permissions: Permission[]) => (permission: Permission) => permissions.includes(permission);
const server = (can = held("server.manage", "connectors.manage")) =>
  fullContext({ desktop: false, here: false, home: false, admin: false, environments: false, advanced: true, identity: true, can });

function WithHeader({ shell }: { shell: SettingsShell }) {
  const [action, setAction] = useState<ReactNode | null>(null);
  return createElement(SettingsShellContext.Provider, { value: { ...shell, setHeaderAction: setAction } },
    createElement("header", { "data-settings-header": "" }, action), createElement(DevicesPage));
}
async function render(ctx = server(), pairRequest = 0) {
  const shell: SettingsShell = { ctx, place: { name: "Fixture office", kind: "server", color: null, named: true }, page: "devices", anchor: null, go: vi.fn() };
  const state = { ...initialState, config: { membership: { authority: "local", pairingCodes: true } } as never, bots: [] as never, appSettingsPhonePairing: pairRequest };
  act(() => root.render(createElement(StoreContext.Provider, { value: { state, dispatch: vi.fn() } as never }, createElement(WithHeader, { shell }))));
  await settle();
}

const OFF = /\/api\/(phones|shared-computers|auth\/pairing)/;
const PAIRING = "[data-add-device], [data-add-group], [data-add-empty], [data-share-open], [data-phone-pairing-action], [data-row-action=pair-again], [data-device-action=pair-again]";

describe("the Devices page on a server in server mode", () => {
  it("offers no control to add, pair or share, and asks no route that is off there", async () => {
    await render();
    expect($("[data-device-row='session:s-phone']")).not.toBeNull();
    expect($(PAIRING)).toBeNull();
    expect($("[data-devices-empty]")).toBeNull();
    expect(requests).toContain("GET /api/auth/sessions");
    expect(requests.filter((request) => OFF.test(request))).toEqual([]);
  });

  it("shows a member no way to add a device and no route of the add flow, only their own device row", async () => {
    scopes = ["client"];
    sessions = [{ ...phone, id: "me", label: "Bob’s laptop" }];
    await render(server(held()));
    expect($(PAIRING)).toBeNull();
    expect($("[data-add-panel], [data-add-back], [data-pair-blocked]")).toBeNull();
    expect($("[data-device-row='session:s-phone']")).toBeNull();
    expect($("[data-devices-page]")?.textContent ?? document.body.textContent).not.toMatch(/desktop app|Add your own server/i);
    expect(requests.filter((request) => OFF.test(request))).toEqual([]);
  });

  it("shows an administrator the signed-in devices and no other way to add one, with no text that sends them elsewhere", async () => {
    await render();
    expect($(PAIRING)).toBeNull();
    expect($("[data-add-panel], [data-add-back], [data-pair-blocked]")).toBeNull();
    expect(document.body.textContent).not.toMatch(/desktop app|Add your own server|Add a device/i);
  });

  it("removes a signed-in device, and says so though its group goes with it", async () => {
    await render();
    await click("[data-device-node='session:s-phone']");
    await click("[data-device-details='session:s-phone'] [data-device-action=remove]");
    expect(requests).toContain("DELETE /api/auth/sessions/s-phone");
    expect($("[data-devices-notice]")?.textContent).toContain("Ada’s iPhone");
  });

  it("asks for the signed-in devices only of someone who may manage the server", async () => {
    await render(server(held("connectors.manage")));
    expect(requests).not.toContain("GET /api/auth/sessions");
  });

  it("lists them for a profile that manages the server without the admin scope", async () => {
    scopes = ["client"];
    await render();
    expect($("[data-device-row='session:s-phone']")).not.toBeNull();
  });

  it("offers no sharing on this computer's tab, and reads its access list without the pairing route", async () => {
    (window as unknown as { ogb: unknown }).ogb = { environments: { state: async () => ({ activeId: "local", environments: [] }), status: async () => [] } };
    sessions = [{ ...phone, id: "s-laptop", label: "Ada’s MacBook", platform: "macos" }];
    await render({ ...server(), desktop: true, here: true, home: true, environments: true });
    await click("[data-devices-tab=this-computer]");
    expect($("[data-access-id='s-laptop']")).not.toBeNull();
    expect($(PAIRING)).toBeNull();
    expect(requests.filter((request) => OFF.test(request))).toEqual([]);
  });

  it("offers to pair no saved server again", async () => {
    (window as unknown as { ogb: unknown }).ogb = { environments: {
      state: async () => ({ activeId: "local", environments: [{ id: "box", kind: "remote", name: "Box", origin: "https://box.example.test" }] }),
      status: async () => [{ id: "box", state: "signedOut", since: NOW }],
    } };
    await render({ ...server(), desktop: true, here: true, home: true, environments: true });
    expect($("[data-device-row='place:box']")).not.toBeNull();
    expect($("[data-row-action=pair-again]")).toBeNull();
    await click("[data-device-node='place:box']");
    expect($(PAIRING)).toBeNull();
  });

  it("uses up a pairing request from a link without opening anything or leaving the page empty", async () => {
    window.history.replaceState(null, "", "/?desktop-settings=phone&pair=open");
    takePhonePairingRequest(window.location.href, true);
    await render(server(), 1);
    expect($("[data-device-row='session:s-phone']")).not.toBeNull();
    expect($("[data-add-panel], [data-add-back]")).toBeNull();
    expect(takePairOnOpen()).toBe(false);
  });

  it("uses up a request to set up a server without opening anything", async () => {
    askServerSetup();
    await render();
    expect($("[data-device-row='session:s-phone']")).not.toBeNull();
    expect(takeServerSetup()).toBe(false);
  });

  it("leaves adding and pairing out of the search", () => {
    const found = (query: string) => searchSettings(query, server(), (entry) => t(entry.labelKey), (page) => t(page.labelKey)).map((hit) => hit.entry.id);
    for (const query of ["add a device", "pair a device", "connect your phone"]) {
      expect(found(query)).not.toContain("add-device");
      expect(found(query)).not.toContain("pair");
    }
  });
});
