// @vitest-environment happy-dom
// The Devices page over a fake server: what the list and the map draw, the servers bots reach over SSH, and that no
// private-network, pairing or sharing control is left on it, even where a desktop bridge would once have offered one.
import { act, createElement, useState, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";
import { forgetSharedSession } from "@/lib/session-reuse";
import { initialState, StoreContext } from "@/state/store";
import { fullContext, resolveSettingsTarget, searchSettings } from "../settings-index";
import { SettingsShellContext, type SettingsShell } from "../settings-shell";
import { DevicesPage } from "./DevicesPage";
import { overrideDeviceMap, SHOW_DEVICE_MAP } from "../../devices/DeviceMap";

// The routes the page reads in the background (server.manage, bots.trust) are asked of whoever holds them.
vi.mock("@/lib/use-permission", async (importOriginal) => ({ ...await importOriginal<typeof import("@/lib/use-permission")>(), serverGrants: () => true }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const NOW = Date.now();

let host: HTMLDivElement;
let root: Root;
let session: unknown;
let sessions: Array<{ id: string; label: string; lastSeenAt: number } & Record<string, unknown>>;
let requests: string[];
let botRows: unknown[] | "forbidden";
let config: Record<string, unknown>;
let go: ReturnType<typeof vi.fn<SettingsShell["go"]>>;

beforeEach(() => {
  setLocale("en");
  forgetSharedSession();
  requests = [];
  session = { kind: "session", id: "s0", label: "Ada's Mac", expiresAt: 0 };
  sessions = [];
  botRows = [];
  config = { profile: { email: "ada@example.com" }, managedPolicy: null };
  vi.stubGlobal("fetch", vi.fn(async (input: string, init?: RequestInit) => {
    const path = new URL(input, "http://127.0.0.1").pathname;
    requests.push(`${init?.method ?? "GET"} ${path}`);
    if (path === "/api/auth/session") return Response.json(session);
    if (path === "/api/auth/sessions") return Response.json({ sessions, current: null });
    if (path === "/api/computers/bots") return botRows === "forbidden" ? Response.json({ error: "admin only" }, { status: 403 }) : Response.json({ now: NOW, rows: botRows });
    if (path === "/api/config" && init?.method === "PUT") return Response.json({ notice: "GPU box is no longer used. Its desktops stay on it.", vps: { configured: false, sshAlias: "", servers: [] } });
    if (path === "/api/config") return Response.json({ membership: { authority: "local", pairingCodes: true } });
    return Response.json({ error: "no route" }, { status: 404 });
  }));
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  go = vi.fn<SettingsShell["go"]>();
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  document.body.innerHTML = "";
  delete (window as unknown as { ogb?: unknown }).ogb;
  vi.unstubAllGlobals();
});

const BOTS = [{ id: "b1", name: "Scout", color: "green" }, { id: "b2", name: "Writer", color: "purple" }, { id: "b3", name: "Builder", color: "orange" }];
const gpu = { configured: true, sshAlias: "", servers: [{ name: "GPU box", sshAlias: "gpu" }] };
const settle = async () => { for (let i = 0; i < 12; i++) await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); }); };
const $ = <T extends Element = HTMLElement>(selector: string) => document.body.querySelector<T & HTMLElement>(selector);
const click = async (selector: string) => { await act(async () => $(selector)!.click()); await settle(); };
const openMapView = () => click("[data-devices-view=map]");
const wait = async (ms: number) => { await act(async () => { await new Promise((resolve) => setTimeout(resolve, ms)); }); await settle(); };
/** Layers this page opened: Settings itself is not in this render, so every role=dialog here sits over it. */
const layers = () => document.querySelectorAll('[role="dialog"], [role="alertdialog"]').length;

let dispatch: ReturnType<typeof vi.fn>;
/** The page under a stand-in for the window's header, which holds the page's one action as Settings does. */
function WithHeader({ shell }: { shell: SettingsShell }) {
  const [action, setAction] = useState<ReactNode | null>(null);
  return createElement(SettingsShellContext.Provider, { value: { ...shell, setHeaderAction: setAction } },
    createElement("header", { "data-settings-header": "" }, action), createElement(DevicesPage));
}
async function render(over: Partial<SettingsShell["ctx"]> = {}, shellOver: Partial<SettingsShell> = {}, header = true) {
  const shell: SettingsShell = { ctx: fullContext({ advanced: false, here: false, ...over }), place: { name: "This computer", kind: "computer", color: null, named: false }, page: "devices", anchor: null, go, ...shellOver };
  const state = { ...initialState, config: config as never, bots: BOTS as never };
  dispatch = vi.fn();
  act(() => root.render(createElement(StoreContext.Provider, { value: { state, dispatch } as never },
    header ? createElement(WithHeader, { shell }) : createElement(SettingsShellContext.Provider, { value: shell }, createElement(DevicesPage)))));
  await settle();
}

describe("the Devices page", () => {
  it("shows which bots use each device, and their names in its details", async () => {
    config = { ...config, vps: gpu };
    botRows = [
      { botId: "b1", kind: "local", computerId: "local", name: null, state: "ready", stateAt: NOW },
      { botId: "b2", kind: "cloud", computerId: "cloud:b2", name: null, state: "asleep", stateAt: NOW },
      { botId: "b3", kind: "vps", computerId: "vps:gpu/dmz-b3", name: "GPU box", state: "ready", stateAt: NOW, vps: { serverId: "vps:gpu", alias: "gpu", container: "dmz-b3" } },
    ];
    await render();
    expect(requests).toContain("GET /api/computers/bots");
    const desktop = $("[data-device-row='cloud:b2']")!;
    expect(desktop.textContent).toContain("Writer’s cloud desktop");
    expect(desktop.querySelector("[data-device-state]")?.textContent).toContain("Asleep");
    await click("[data-device-node='vps:gpu']");
    expect($("[data-device-details='vps:gpu'] [data-device-bot-names]")?.textContent).toContain("Builder");
    expect($("[data-device-node=here]")?.getAttribute("aria-label")).toContain("Bots here: Scout");
  });

  it("marks a device nothing here checks with a grey dot and says when it is checked, so every row's words start at one edge", async () => {
    config = { ...config, vps: gpu };
    await render();
    const state = $("[data-device-row='vps:gpu'] [data-device-state]")!;
    expect(state.getAttribute("data-device-state")).toBe("unknown");
    expect(state.querySelector("[data-device-unchecked]")?.className).toContain("rounded-full");
    expect(state.textContent).toBe("Checked when a bot uses it · Secure login (SSH)");
    const edges = [...document.querySelectorAll("[data-device-state]")].map((one) => one.firstElementChild?.className);
    expect(new Set(edges).size).toBe(1);
  });

  it("opens a named SSH server's row from its link on AI, once, and names its kind as AI does", async () => {
    config = { ...config, vps: gpu };
    await render({}, { anchor: "ssh:gpu" });
    await wait(20);
    const details = $("[data-device-details='vps:gpu']")!;
    expect(details).not.toBeNull();
    expect(details.textContent).toContain("Your own server (SSH)");
    expect(document.activeElement).toBe($("[data-device-node='vps:gpu']"));
    await click("[data-device-node='vps:gpu']");
    expect($("[data-device-details]"), "closes like any row").toBeNull();
  });

  it("opens a server bots reach over SSH in its editor, in place, and closes with the server's notice once it is removed", async () => {
    config = { ...config, vps: gpu };
    await render();
    await click("[data-device-node='vps:gpu']");
    expect($<HTMLInputElement>("[data-device-details='vps:gpu'] [data-vps-server=gpu] input")?.value).toBe("GPU box");
    expect(layers()).toBe(0);
    await click("[data-device-details='vps:gpu'] [data-vps-server=gpu] button[aria-label^='Remove']");
    expect(requests).toContain("PUT /api/config");
    expect($("[data-device-details]")).toBeNull();
    expect($("[role=status]")?.textContent).toContain("GPU box is no longer used");
  });
});


describe("Settings sends the old phone address to its block on Devices", () => {
  const ctx = fullContext({ advanced: false });
  it("the old section phone opens Devices at phones, and that block is on the page", async () => {
    expect(resolveSettingsTarget("phone", ctx)).toMatchObject({ page: "devices", anchor: "phones" });
    await render({}, { anchor: "phones" });
    expect($("[data-settings-block=phones]")).not.toBeNull();
  });

  it("search for phone lands on Devices at phones first", () => {
    const [first] = searchSettings("phone", ctx, (entry) => entry.id, (page) => page.id);
    expect(first?.entry).toMatchObject({ page: "devices", anchor: "phones" });
  });
});

describe("what is left of the page", () => {
  it("offers no private network, tabs, sharing or pairing, and asks no route that is off, even where a desktop bridge is present", async () => {
    (window as unknown as { ogb: unknown }).ogb = {
      platform: "darwin",
      environments: { state: async () => ({ activeId: "local", environments: [{ id: "box", kind: "remote", name: "Box", origin: "https://box.example.test" }] }), status: async () => [] },
      companion: { state: async () => ({ enabled: true, devices: [], routes: {} }) },
    };
    await render({ here: true, advanced: true, identity: true, can: () => true });
    expect($("[data-private-network], [data-devices-tab], [data-share-open], [data-add-device], [data-phone-pairing-action], [data-computer-name], [data-settings-block=reach], [data-settings-block=access]")).toBeNull();
    expect($("[data-device-row='place:box']")).toBeNull();
    expect(requests.filter((request) => /\/api\/(phones|shared-computers|auth\/pairing|share)/.test(request))).toEqual([]);
  });

  it("is the list with this place first, then the groups that have devices, and no tabs", async () => {
    config = { ...config, vps: gpu };
    await render({ identity: true, can: () => true });
    expect([...document.querySelectorAll("section[data-settings-block]")].map((section) => section.getAttribute("data-settings-block"))).toEqual(["here", "group-servers"]);
  });
});

describe("a server bots reach over SSH, in its details", () => {
  it("labels every field, says its SSH name and what the limits do, and keeps Remove apart in red", async () => {
    config = { ...config, vps: gpu };
    await render();
    await click("[data-device-node='vps:gpu']");
    const editor = $("[data-device-details='vps:gpu'] [data-vps-server=gpu]")!;
    const labels = [...editor.querySelectorAll("label")].map((label) => label.textContent);
    expect(labels).toEqual(["Name", "Memory for each bot (GB)", "Processor cores for each bot"]);
    for (const label of editor.querySelectorAll("label")) expect(document.getElementById(label.htmlFor)?.tagName).toBe("INPUT");
    expect(editor.querySelector("[data-vps-ssh-name]")?.textContent).toBe("Name in your SSH settings: gpu");
    expect(editor.querySelector("[data-vps-limits-line]")?.textContent).toContain("Left empty, it gets 4 GB and 2 cores.");
    expect(editor.querySelector("button[data-danger]")?.textContent).toBe("Remove");
    expect($("[data-device-details='vps:gpu']")?.textContent).not.toContain("Name and limits");
  });
});

describe("the map view", () => {
  afterEach(() => overrideDeviceMap(null));

  it("can be turned off", async () => {
    expect(SHOW_DEVICE_MAP).toBe(true);
    overrideDeviceMap(false);
    await render();
    expect($("[data-settings-block=map]")).toBeNull();
    expect($("[data-devices-view=map]")).toBeNull();
    expect($("[data-settings-block=here] h3")?.textContent).toBe("You’re here");
  });

  it("with nothing else connected, draws the hub alone and says so", async () => {
    overrideDeviceMap(true);
    await render();
    await openMapView();
    expect([...document.querySelectorAll("[data-map-node]")].map((node) => node.getAttribute("data-map-node"))).toEqual(["here"]);
    expect($("[data-map-empty]")?.textContent).toBe("Nothing else is connected yet");
    expect($("[data-map-summary]")?.textContent).toBe("Nothing else is connected yet");
  });

  it("draws nothing while it is turned off", async () => {
    config = { ...config, vps: gpu };
    overrideDeviceMap(false);
    await render();
    expect($("[data-settings-block=map]")).toBeNull();
    expect($("[data-map-node]")).toBeNull();
    expect($("[data-device-node='vps:gpu']")).not.toBeNull();
  });

});
