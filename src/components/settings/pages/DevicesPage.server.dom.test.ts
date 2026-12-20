// @vitest-environment happy-dom
// The Devices page on a server in server mode: lent computers and Cloud phones are off there, so the page offers none
// of them and never asks for their routes, and nothing in it pairs a device.
import { act, createElement, useState, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLocale, t } from "@/lib/i18n";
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

beforeEach(() => {
  setLocale("en");
  forgetSharedSession();
  requests = [];
  vi.stubGlobal("fetch", vi.fn(async (input: string, init?: RequestInit) => {
    const path = new URL(input, "http://127.0.0.1").pathname;
    requests.push(`${init?.method ?? "GET"} ${path}`);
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
  vi.unstubAllGlobals();
});

const settle = async () => { for (let i = 0; i < 12; i++) await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); }); };
const $ = <T extends Element = HTMLElement>(selector: string) => document.body.querySelector<T & HTMLElement>(selector);

const held = (...permissions: Permission[]) => (permission: Permission) => permissions.includes(permission);
const server = (can = held("server.manage", "connectors.manage")) =>
  fullContext({ desktop: false, here: false, home: false, environments: false, advanced: true, identity: true, can });

function WithHeader({ shell }: { shell: SettingsShell }) {
  const [action, setAction] = useState<ReactNode | null>(null);
  return createElement(SettingsShellContext.Provider, { value: { ...shell, setHeaderAction: setAction } },
    createElement("header", { "data-settings-header": "" }, action), createElement(DevicesPage));
}
async function render(ctx = server()) {
  const shell: SettingsShell = { ctx, place: { name: "Fixture office", kind: "server", color: null, named: true }, page: "devices", anchor: null, go: vi.fn() };
  const state = { ...initialState, config: { membership: { authority: "local", pairingCodes: true } } as never, bots: [] as never };
  act(() => root.render(createElement(StoreContext.Provider, { value: { state, dispatch: vi.fn() } as never }, createElement(WithHeader, { shell }))));
  await settle();
}

const OFF = /\/api\/(phones|shared-computers|auth\/pairing)/;
const PAIRING = "[data-add-device], [data-add-group], [data-add-empty], [data-share-open], [data-phone-pairing-action], [data-row-action=pair-again], [data-device-action=pair-again]";

describe("the Devices page on a server in server mode", () => {
  it("offers no control to add, pair or share, with no text that sends the person elsewhere, and asks no route that is off there", async () => {
    await render();
    expect($(PAIRING)).toBeNull();
    expect($("[data-add-panel], [data-add-back], [data-pair-blocked], [data-devices-empty]")).toBeNull();
    expect(document.body.textContent).not.toMatch(/desktop app|Add your own server|Add a device/i);
    expect(requests.filter((request) => OFF.test(request))).toEqual([]);
  });

  it("leaves adding and pairing out of the search", () => {
    const found = (query: string) => searchSettings(query, server(), (entry) => t(entry.labelKey), (page) => t(page.labelKey)).map((hit) => hit.entry.id);
    for (const query of ["add a device", "pair a device", "connect your phone"]) {
      expect(found(query)).not.toContain("add-device");
      expect(found(query)).not.toContain("pair");
    }
  });
});
