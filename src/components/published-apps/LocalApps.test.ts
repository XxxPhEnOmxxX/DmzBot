// @vitest-environment happy-dom
// Saved apps on the apps page: the section, its cards and their actions, and one app open in its own view.
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { LocalApp } from "../../../shared/local-apps";
import { botHtmlDocument } from "../../../shared/app-frame/document";
import { pageGivenTo, stubFrameWindows } from "@/testing/frame-window";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const fixture = vi.hoisted(() => ({
  state: {
    bots: [{ id: "mira", name: "Mira", color: "blue", threadId: "main", tasks: [{ threadId: "main" }, { threadId: "sales" }] }],
    groups: [],
    config: {},
  },
  dispatch: vi.fn(),
  api: vi.fn(),
}));
class FakeApiError extends Error {
  status: number; body?: Record<string, unknown>;
  constructor(message: string, status: number, body?: Record<string, unknown>) { super(message); this.status = status; this.body = body; }
}
vi.mock("@/state/store", () => ({ useStore: () => ({ state: fixture.state, dispatch: fixture.dispatch, flushBotPatches: async () => null }), api: fixture.api, ApiError: FakeApiError }));
vi.mock("@/state/api", () => ({ api: fixture.api, ApiError: FakeApiError }));

const { PublishedAppsPage } = await import("./PublishedAppsPage");
const { REMOVE_UNDO_MS } = await import("./LocalAppsSection");
const { openLocalApp, resetLocalApps } = await import("@/lib/local-apps");
const { resetAppInstall } = await import("@/lib/local-app-install");

const NOW = Date.parse("2026-11-26T12:00:00Z");
const app = (id: string, name: string, more: Partial<LocalApp> = {}): LocalApp => ({
  id, name, botId: "mira", bot: { name: "Mira", color: "blue" }, threadId: "sales", messageId: `m-${id}`, versions: [{ rev: 0, at: NOW }], rev: 0,
  createdAt: NOW - 86_400_000, updatedAt: NOW - 2 * 3_600_000, manifest: { name }, chat: true, ...more,
});
const BOARD = app("la_board0000000000000", "Sales board", { versions: [{ rev: 0, at: NOW }, { rev: 1, at: NOW }, { rev: 2, at: NOW }], rev: 2 });
const ROTA = app("la_rota00000000000000", "Staff rota", { chat: false, botId: "gone", bot: null });
const SAMPLE = app("la_starter_ledger__", "Ledger", { chat: false, botId: "", threadId: "", messageId: "la_starter_ledger__", bot: null, sample: true });

let root: Root;
let host: HTMLElement;
let saved: LocalApp[];
let published: unknown[];
const calls: Array<{ method: string; path: string; body?: unknown }> = [];

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  stubFrameWindows();
  saved = [BOARD, ROTA];
  published = [];
  calls.length = 0;
  fixture.dispatch.mockReset();
  fixture.state.config = {};
  fixture.api.mockReset();
  fixture.api.mockImplementation(async (path: string, init?: { method?: string; body?: string }) => {
    const method = init?.method ?? "GET";
    calls.push({ method, path, ...(init?.body ? { body: JSON.parse(init.body) } : {}) });
    if (path === "/api/published-apps") return { apps: published };
    if (path.startsWith("/api/published-apps/framing")) return { framing: "blocked" };
    if (path === "/api/local-apps") return { apps: saved };
    if (path.endsWith("/rpc")) return { columns: [{ name: "region", type: "VARCHAR" }], rows: [{ region: "north" }], truncated: false };
    const one = /^\/api\/local-apps\/(la_\w+)(\/app)?/.exec(path);
    const found = saved.find((candidate) => candidate.id === one?.[1]);
    if (!one || !found) throw new FakeApiError("No such app.", 404);
    if (one[2]) {
      const rev = new URL(path, "http://dmz.test").searchParams.get("rev");
      return botHtmlDocument({ messageId: found.messageId, rev: Number(rev), html: `<p>${found.name} version ${Number(rev) + 1}</p>`,
        ...(found.manifest.uses ? { uses: found.manifest.uses as Array<"data" | "state"> } : {}) });
    }
    if (method === "DELETE") { saved = saved.filter((candidate) => candidate.id !== found.id); return { ok: true }; }
    if (method === "PATCH") {
      const change = JSON.parse(init!.body!) as { name?: string; pinnedRev?: number | null };
      const next = { ...found, ...(change.name ? { name: change.name } : {}),
        ...(change.pinnedRev !== undefined ? { pinnedRev: change.pinnedRev ?? undefined, rev: change.pinnedRev ?? found.versions.at(-1)!.rev } : {}) };
      saved = saved.map((candidate) => (candidate.id === found.id ? next : candidate));
      return { app: next };
    }
    return { app: found };
  });
  resetLocalApps();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); vi.useRealTimers(); vi.unstubAllGlobals(); });

const settle = () => act(async () => { for (let i = 0; i < 6; i += 1) await new Promise((resolve) => setTimeout(resolve, 0)); });
const show = async () => { await act(async () => root.render(createElement(PublishedAppsPage))); await settle(); };
const card = (id: string) => host.querySelector<HTMLElement>(`[data-local-app="${id}"]`)!;
const button = (within: ParentNode, name: string) => [...within.querySelectorAll("button")].find((one) => (one.getAttribute("aria-label") ?? one.textContent?.trim()) === name)!;
const menuItem = (name: string) => [...([...document.querySelectorAll("[role=menu]")].at(-1)?.querySelectorAll<HTMLElement>("[role=menuitem], [role=menuitemradio], [role=menuitemcheckbox]") ?? [])]
  .find((one) => one.textContent?.includes(name))!;

describe("saved apps on the apps page", () => {
  it("says how to get one when nothing is saved, above the published apps", async () => {
    saved = [];
    published = [{ id: "page-a", source: "page", title: "Bakery", url: "https://abcdefghijklmnopqrstuvwxyz.dmzbot-pages.example/", bot: { id: "mira", name: "Mira" },
      threadId: "main", publishedAt: NOW, access: "link", canDelete: true }];
    await show();
    const headings = [...host.querySelectorAll("h2")].map((heading) => heading.textContent);
    expect(headings.slice(0, 2)).toEqual(["On this computer", "Published"]);
    expect(host.querySelector("[data-local-apps-empty]")?.textContent).toBe("No saved apps yetAsk a bot to build a page, then Save as app.");
  });

  it("shows one empty state, not two, when nothing is saved or published", async () => {
    saved = [];
    await show();
    expect(host.querySelector("[data-apps-empty]")?.textContent).toBe("No apps yetAsk a bot to build a page, then save it as an app or publish it.");
    expect(host.querySelector("[data-local-apps-empty]")).toBeNull();
    expect(host.textContent).not.toContain("Nothing published yet");
  });

  it("words the place as this Cloud on a Cloud", async () => {
    fixture.state.config = { cloudHome: true };
    await show();
    expect(host.querySelector("h2")?.textContent).toBe("In this Cloud");
  });

  it("shows a card for each app with its name, its bot and when it changed", async () => {
    await show();
    expect([...host.querySelectorAll("[data-local-app-name]")].map((title) => title.textContent)).toEqual(["Sales board", "Staff rota"]);
    expect(card(BOARD.id).textContent).toContain("Mira · 2 hr ago");
    expect(card(ROTA.id).textContent).toContain("Bot removed");
    expect(button(card(BOARD.id), "Open in its own window")).toBeUndefined();
  });

  it("labels a starter app Sample, with no chat to go to, in its card and its view", async () => {
    saved = [BOARD, SAMPLE];
    await show();
    expect(card(SAMPLE.id).textContent).toContain("Sample · 2 hr ago");
    expect(card(SAMPLE.id).textContent).not.toContain("Bot removed");
    act(() => button(card(SAMPLE.id), "More for Ledger").click());
    expect(menuItem("Go to chat")).toBeUndefined();
    expect(menuItem("Remove")).toBeDefined();
    act(() => button(card(SAMPLE.id), "Open Ledger").click());
    await settle();
    const header = host.querySelector("header")!.textContent;
    expect(header).toContain("Sample");
    expect(header).not.toContain("By ");
    expect(button(host, "Go to chat")).toBeUndefined();
    expect(host.textContent).not.toContain("chat it came from");
    expect(host.querySelector(`[data-local-app-view="${SAMPLE.id}"]`)?.getAttribute("data-local-app-state")).toBe("live");
  });

  it("offers no Rename or Remove on a sample this person may not change, and still opens it", async () => {
    const theirs = app("la_theirs00000000000", "Their board", { canChange: false });
    saved = [{ ...SAMPLE, canChange: false }, theirs];
    await show();
    expect(button(card(SAMPLE.id), "More for Ledger")).toBeUndefined();
    act(() => button(card(theirs.id), "More for Their board").click());
    expect(menuItem("Rename")).toBeDefined();
    expect(menuItem("Remove")).toBeDefined();
    act(() => button(card(SAMPLE.id), "Open Ledger").click());
    await settle();
    expect(host.querySelector(`[data-local-app-view="${SAMPLE.id}"]`)?.getAttribute("data-local-app-state")).toBe("live");
    expect(calls.some((call) => call.method !== "GET")).toBe(false);
  });

  it("offers Rename and Remove on a sample this person may change", async () => {
    saved = [{ ...SAMPLE, canChange: true }];
    await show();
    act(() => button(card(SAMPLE.id), "More for Ledger").click());
    expect(menuItem("Rename")).toBeDefined();
    expect(menuItem("Remove")).toBeDefined();
  });

  it("opens an app in its own window on the desktop", async () => {
    const openWindow = vi.fn(async () => true);
    vi.stubGlobal("ogb", { localApps: { openWindow, openChat: vi.fn() } });
    await show();
    act(() => button(card(BOARD.id), "Open in its own window").click());
    expect(openWindow).toHaveBeenCalledWith(BOARD.id);
  });

  it("renames in place, Esc keeping the old name", async () => {
    await show();
    act(() => button(card(BOARD.id), "More for Sales board").click());
    await act(async () => menuItem("Rename").click());
    const field = card(BOARD.id).querySelector<HTMLInputElement>("[data-local-app-name-field]")!;
    expect(document.activeElement).toBe(field);
    act(() => field.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
    expect(calls.some((call) => call.method === "PATCH")).toBe(false);
    act(() => button(card(BOARD.id), "More for Sales board").click());
    await act(async () => menuItem("Rename").click());
    const again = card(BOARD.id).querySelector<HTMLInputElement>("[data-local-app-name-field]")!;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(again, "Team board");
      again.dispatchEvent(new Event("input", { bubbles: true }));
    });
    act(() => again.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
    await settle();
    expect(calls.find((call) => call.method === "PATCH")).toEqual({ method: "PATCH", path: `/api/local-apps/${BOARD.id}`, body: { name: "Team board" } });
    expect(card(BOARD.id).querySelector("[data-local-app-name]")?.textContent).toBe("Team board");
  });

  it("removes at once with Undo, and tells the server only once Undo has passed", async () => {
    await show();
    vi.useFakeTimers({ now: NOW, toFake: ["Date", "setTimeout", "clearTimeout"] });
    act(() => button(card(ROTA.id), "More for Staff rota").click());
    await act(async () => menuItem("Remove").click());
    expect(card(ROTA.id)).toBeNull();
    expect(host.textContent).toContain("“Staff rota” removed.");
    act(() => button(host, "Undo").click());
    expect(card(ROTA.id)).not.toBeNull();
    act(() => button(card(ROTA.id), "More for Staff rota").click());
    await act(async () => menuItem("Remove").click());
    expect(calls.some((call) => call.method === "DELETE")).toBe(false);
    await act(async () => { await vi.advanceTimersByTimeAsync(REMOVE_UNDO_MS + 10); });
    expect(calls.filter((call) => call.method === "DELETE").map((call) => call.path)).toEqual([`/api/local-apps/${ROTA.id}`]);
    expect(host.textContent).not.toContain("removed.");
  });

  it("goes to the chat it came from, and offers no chat once it is gone", async () => {
    await show();
    act(() => button(card(BOARD.id), "More for Sales board").click());
    await act(async () => menuItem("Go to chat").click());
    expect(fixture.dispatch).toHaveBeenCalledWith({ type: "switchTask", botId: "mira", threadId: "sales" });
    act(() => button(card(ROTA.id), "More for Staff rota").click());
    expect(menuItem("Go to chat")).toBeUndefined();
  });
});

describe("a saved app open in its own view", () => {
  it("fills the page with the app's frame, sandboxed as in the chat, under its name", async () => {
    await show();
    act(() => button(card(BOARD.id), "Open Sales board").click());
    await settle();
    const view = host.querySelector<HTMLElement>(`[data-local-app-view="${BOARD.id}"]`)!;
    expect(view.dataset.localAppState).toBe("live");
    expect(host.querySelector("h1")?.textContent).toBe("Sales board");
    const frame = view.querySelector("iframe")!;
    expect(frame.getAttribute("sandbox")).toBe("allow-scripts allow-forms");
    expect(pageGivenTo(frame)).toContain("Sales board version 3");
    expect(calls.find((call) => call.path.startsWith(`/api/local-apps/${BOARD.id}/app`))!.path).toContain("rev=2");
    act(() => button(host, "Back to apps").click());
    expect(host.querySelector("[data-local-app-view]")).toBeNull();
  });

  it("keeps an earlier version from the version menu, and follows the newest again", async () => {
    openLocalApp(BOARD.id);
    await show();
    expect(host.querySelector("[data-local-app-version]")?.textContent).toBe("Version 3");
    act(() => button(host, "Versions").click());
    await act(async () => menuItem("Version 1").click());
    await settle();
    expect(calls.find((call) => call.method === "PATCH")?.body).toEqual({ pinnedRev: 0 });
    expect(host.querySelector("[data-local-app-version]")?.textContent).toBe("Version 1 · kept");
    expect(pageGivenTo(host.querySelector("iframe")!)).toContain("Sales board version 1");
    act(() => button(host, "Versions").click());
    await act(async () => menuItem("Newest").click());
    await settle();
    expect(calls.filter((call) => call.method === "PATCH").at(-1)?.body).toEqual({ pinnedRev: null });
    expect(pageGivenTo(host.querySelector("iframe")!)).toContain("Sales board version 3");
  });

  it("goes to the chat from the header, and has none for an app whose chat is gone", async () => {
    openLocalApp(BOARD.id);
    await show();
    act(() => button(host, "Go to chat").click());
    expect(fixture.dispatch).toHaveBeenCalledWith({ type: "switchTask", botId: "mira", threadId: "sales" });
    act(() => openLocalApp(ROTA.id));
    await settle();
    expect(button(host, "Go to chat")).toBeUndefined();
  });

  it("says so when the app is gone", async () => {
    openLocalApp("la_missing0000000000");
    await show();
    expect(host.textContent).toContain("This app is no longer here.");
  });
});

describe("installing a saved app on this computer", () => {
  beforeEach(() => { resetAppInstall(); });

  it("offers nothing in the browser, where launchers can't be installed", async () => {
    await show();
    act(() => button(card(ROTA.id), "More for Staff rota").click());
    expect(menuItem("Install on this computer")).toBeUndefined();
    expect(host.querySelector("[data-local-app-installed]")).toBeNull();
  });
});

describe("a saved app's live data and state", () => {
  const frame = () => host.querySelector<HTMLIFrameElement>("[data-local-app-view] iframe")!;
  const fromPage = (data: unknown) => act(async () => {
    window.dispatchEvent(new MessageEvent("message", { data, source: frame().contentWindow as unknown as MessageEventSource }));
    for (let i = 0; i < 4; i += 1) await new Promise((resolve) => setTimeout(resolve, 0));
  });
  let toPage: Array<{ id?: unknown; result?: unknown; error?: { message?: string } }>;
  const handshake = async () => {
    toPage = [];
    vi.spyOn(frame().contentWindow!, "postMessage").mockImplementation((message: unknown) => { toPage.push(message as never); });
    await fromPage({ jsonrpc: "2.0", id: "init", method: "ui/initialize", params: {} });
    await fromPage({ jsonrpc: "2.0", method: "ui/notifications/initialized", params: {} });
  };
  const QUERY = { jsonrpc: "2.0", id: "q1", method: "dmzbot/data/query", params: { sql: "SELECT region FROM sales" } };

  it("queries its bot's data through the page route, with its source conversation and message", async () => {
    saved = [{ ...BOARD, manifest: { name: "Sales board", uses: ["data", "state"] } }];
    openLocalApp(BOARD.id);
    await show();
    await handshake();
    await fromPage(QUERY);
    const call = calls.find((one) => one.path.endsWith("/rpc"))!;
    expect(call).toEqual({ method: "POST", path: `/api/bots/mira/apps/m-${BOARD.id}/rpc`,
      body: { threadId: "sales", method: "dmzbot/data/query", params: { sql: "SELECT region FROM sales" } } });
    expect(toPage.find((message) => message.id === "q1")?.result).toEqual({ columns: [{ name: "region", type: "VARCHAR" }], rows: [{ region: "north" }], truncated: false });
    expect(host.querySelector("[data-local-app-chat-gone]")).toBeNull();
  });

  it("says once that its chat was deleted, and answers the page's calls with why, asking no server", async () => {
    saved = [{ ...ROTA, manifest: { name: "Staff rota", uses: ["data"] } }];
    openLocalApp(ROTA.id);
    await show();
    expect(host.querySelector("[data-local-app-chat-gone]")?.textContent).toBe("This app's chat was deleted, so its live data and saved state aren't available.");
    await handshake();
    await fromPage(QUERY);
    expect(calls.some((one) => one.path.endsWith("/rpc"))).toBe(false);
    expect(toPage.find((message) => message.id === "q1")?.error?.message).toBe("This app's chat was deleted, so its live data and saved state aren't available.");
  });
});

