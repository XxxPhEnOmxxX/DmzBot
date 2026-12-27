// @vitest-environment happy-dom
// The app's own wiring of the Studio: what takes the map's place, and where each way out leads.
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { forgetBotListOpen } from "./lib/studio/bot-list-open";
import { setTeamChats } from "./state/team-chats";
import { initialState, type Action, type AppState, type Bot } from "./state/store";

const bot = (id: string): Bot => ({
  id, threadId: `${id}-1`, name: id, title: "", description: "", color: "green", notifications: true, unread: false, busy: false, messages: [],
  modelSelection: { instanceId: "test", model: "m" },
});
let state: AppState, dispatched: Action[];
vi.mock("./state/store", async (original) => ({
  ...await original<typeof import("./state/store")>(),
  StoreProvider: ({ children }: { children: unknown }) => children,
  useStore: () => ({ state, dispatch: (action: Action) => { dispatched.push(action); }, flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} }),
}));
vi.mock("./lib/analytics", () => ({ initAnalytics: () => {}, track: () => {}, emailGateDone: () => true }));
vi.mock("./components/studio/StudioPage", () => ({ StudioPage: ({ shown }: { shown: boolean }) => createElement("div", { "data-map": shown }) }));
const { default: App } = await import("./App");

let root: Root, container: HTMLDivElement;
const settle = async () => { for (let i = 0; i < 5; i++) await new Promise((resolve) => setTimeout(resolve, 0)); };
const show = async (patch: Partial<AppState>) => { state = { ...state, ...patch }; flushSync(() => root.render(createElement(App))); await settle(); };
const map = () => container.querySelector<HTMLElement>("[data-map]")?.dataset.map ?? null;
const chat = () => container.querySelector<HTMLElement>("[data-studio-chat]")?.dataset.studioChat ?? null;

beforeEach(() => {
  dispatched = [];
  localStorage.clear();
  forgetBotListOpen();
  vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 200, headers: { "content-type": "application/json" } })));
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(() => new DOMRect(0, 0, 1100, 800));
  state = { ...initialState, connected: true, hydrated: true, selectedId: "payables", bots: [bot("payables"), bot("release")], activeView: "studio" };
  container = document.body.appendChild(document.createElement("div"));
  root = createRoot(container);
});
afterEach(() => { root.unmount(); container.remove(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

it("shows the map alone, though a bot is selected, and its conversation beside it once open", async () => {
  await show({});
  expect([map(), chat(), container.querySelector("[data-tour=composer]")]).toEqual(["true", null, null]);
  await show({ activeView: "chat" });
  expect([map(), chat()]).toEqual(["true", "beside"]);
  expect(container.querySelector("[data-studio-chat] [data-tour=composer] textarea")).not.toBeNull();
  container.querySelector<HTMLButtonElement>("[data-chat-pane-close]")!.click();
  expect(dispatched).toContainEqual({ type: "showStudio" });
});

it.each([["settings", { settingsOpen: true }], ["computer", { computerOpen: true }], ["inspector", { inspectorOpen: true }]] as [string, Partial<AppState>][])("puts the conversation in the map's place while its %s is open", async (_, panel) => {
  await show({ activeView: "chat" });
  const field = container.querySelector("textarea");
  await show(panel);
  expect([map(), chat()]).toEqual(["false", "full"]);
  await show({ settingsOpen: false, computerOpen: false, inspectorOpen: false });
  expect([map(), chat()]).toEqual(["true", "beside"]);
  expect(container.querySelector("textarea")).toBe(field);
});

it("says an action's error on the map, and leaves it to the conversation once that is open", async () => {
  await show({ error: "routine refused" });
  expect(container.querySelector("[data-shell-error]")?.textContent).toContain("routine refused");
  await show({ activeView: "chat" });
  expect(container.querySelector("[data-shell-error]")).toBeNull();
});

it("waits for the server before the map", async () => {
  await show({ hydrated: undefined, connected: false, bots: [] });
  expect([map(), container.querySelector("[data-app-loading]") !== null]).toEqual([null, true]);
});

it("shows the map with no bots", async () => {
  await show({ bots: [], selectedId: "" });
  expect(map()).toBe("true");
});

const list = () => container.querySelector<HTMLElement>("[data-sidebar]")!;
const listButton = () => container.querySelector<HTMLButtonElement>('[data-rail="list"]')!;
// Outside a team: there, a bot opens to the person's own conversation, once the server has said which is theirs.
const digit = async (key: string) => { setTeamChats(null); window.dispatchEvent(new KeyboardEvent("keydown", { key, ctrlKey: true, cancelable: true })); await settle(); };
const chosen = () => dispatched.flatMap((action) => (action.type === "select" ? [action.id] : []));

it("comes with the bot list closed, and keeps it open from bot to bot once opened", async () => {
  await show({});
  expect(list().hasAttribute("data-closed")).toBe(true);
  listButton().click();
  await settle();
  expect(list().hasAttribute("data-closed")).toBe(false);
  await show({ activeView: "chat", selectedId: "release" });
  await show({ selectedId: "payables" });
  expect(list().hasAttribute("data-closed")).toBe(false);
  listButton().click();
  await settle();
  expect(list().hasAttribute("data-closed")).toBe(true);
});

it("numbers the bots in the list's own order while it is closed", async () => {
  await show({ bots: [bot("payables"), { ...bot("release"), pinned: true }] });
  listButton().click();
  await settle();
  await digit("1");
  expect(chosen()).toEqual(["release"]);
  listButton().click();
  await settle();
  dispatched = [];
  await digit("1");
  await digit("2");
  expect(chosen()).toEqual(["release", "payables"]);
});
