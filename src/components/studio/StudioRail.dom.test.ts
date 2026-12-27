// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { forgetBotListOpen } from "@/lib/studio/bot-list-open";
import { setLocale } from "@/lib/i18n";
import { TOUR_STEPS } from "@/lib/guided-tour";
import { initialState, StoreContext, type AppState, type Bot, type Group } from "@/state/store";

const news = vi.hoisted(() => ({ inbox: { pending: false, unread: false }, automations: false, files: 0 }));
vi.mock("../SidebarInboxRow", async (original) => ({ ...await original<typeof import("../SidebarInboxRow")>(), useInboxNews: () => news.inbox }));
vi.mock("../SidebarFooterNav", async (original) => ({ ...await original<typeof import("../SidebarFooterNav")>(), useAutomationsNeedYou: () => news.automations }));
vi.mock("@/lib/session", async (original) => ({ ...await original<typeof import("@/lib/session")>(), readSessionState: async () => ({ kind: "loopback" }) }));
const { StudioRail } = await import("./StudioRail");

vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
const bot = (id: string, extra: Partial<Bot> = {}): Bot => ({ id, threadId: `${id}-1`, name: id, title: "", description: "", color: "green", notifications: true, unread: false, busy: false, messages: [],
  modelSelection: { instanceId: "test", model: "m" }, ...extra });
let root: Root, host: HTMLElement, dispatch: ReturnType<typeof vi.fn>;
const show = async (patch: Partial<AppState> = {}) => {
  const value = { state: { ...initialState, bots: [bot("payables"), bot("release")], activeView: "studio", ...patch }, dispatch } as never;
  await act(async () => { root.render(createElement(StoreContext.Provider, { value }, createElement(StudioRail))); });
};
const button = (name: string) => host.querySelector<HTMLButtonElement>(`[data-rail="${name}"]`);
const press = (name: string) => act(() => button(name)!.click());
const list = () => ({ name: button("list")!.getAttribute("aria-label"), dot: button("list")!.querySelector("[data-rail-dot]") !== null, text: button("list")!.textContent });

beforeEach(() => {
  setLocale("en");
  localStorage.clear();
  forgetBotListOpen();
  Object.assign(news, { inbox: { pending: false, unread: false }, automations: false });
  dispatch = vi.fn();
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({})));
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); });

it("goes to the Studio, Automations, the team's files and Apps, and marks where the person is", async () => {
  await show({ config: { ...initialState.config, team: { name: "Harbor Dental" } } as never });
  for (const name of ["studio", "automations", "files", "apps"]) press(name);
  expect(dispatch.mock.calls.map(([action]) => action)).toEqual([{ type: "showStudio" }, { type: "showRoutines", view: "list" }, { type: "showTeamFiles" }, { type: "togglePlugins", open: true }]);
  expect([...host.querySelectorAll("[aria-current=page]")].map((node) => node.getAttribute("data-rail"))).toEqual(["studio"]);
  await show({ activeView: "routines" });
  expect([...host.querySelectorAll("[aria-current=page]")].map((node) => node.getAttribute("data-rail"))).toEqual(["automations"]);
  expect(button("files"), "only a team has files").toBeNull();
});

it("counts a conversation as being in the Studio", async () => {
  await show({ activeView: "chat" });
  expect(button("studio")!.getAttribute("aria-current")).toBe("page");
});

it("opens and closes the list, by its button and by the keyboard", async () => {
  await show();
  expect(button("list")!.getAttribute("aria-expanded")).toBe("false");
  press("list");
  expect(button("list")!.getAttribute("aria-expanded")).toBe("true");
  act(() => { window.dispatchEvent(new KeyboardEvent("keydown", { key: "\\", ctrlKey: true, cancelable: true })); });
  expect(button("list")!.getAttribute("aria-expanded")).toBe("false");
});

it("gives the focus back to its button when the list closes over it", async () => {
  await show();
  press("list");
  const row = host.appendChild(document.createElement("aside"));
  row.setAttribute("data-sidebar", "");
  const inside = row.appendChild(document.createElement("button"));
  inside.focus();
  act(() => { window.dispatchEvent(new KeyboardEvent("keydown", { key: "\\", metaKey: true, cancelable: true })); });
  expect(document.activeElement).toBe(button("list"));
});

const group = { id: "ops", threadId: "ops-1", name: "Ops", memberIds: [], messages: [], unread: true } as unknown as Group;
it.each([
  ["nothing", {}, {}, "Bot list", false],
  ["an unread bot", { bots: [bot("payables", { unread: true })] }, {}, "Bot list · Unread messages", true],
  ["an unread group", { groups: [group] }, {}, "Bot list · Unread messages", true],
  ["a bot that waits", { bots: [bot("payables", { activity: "waiting-on-you" })] }, {}, "Bot list · Something needs you", true],
  ["both", { bots: [bot("payables", { activity: "waiting-on-you", unread: true })] }, {}, "Bot list · Something needs you · Unread messages", true],
  ["an archived bot's news", { bots: [bot("payables", { unread: true, hidden: true })] }, {}, "Bot list", false],
  ["the inbox asking", {}, { pending: true, unread: false }, "Bot list · Something needs you", true],
  ["the inbox unread", {}, { pending: false, unread: true }, "Bot list · Unread messages", true],
] as [string, Partial<AppState>, Partial<typeof news.inbox>, string, boolean][])("with the list closed, says of %s with a dot and in words, never a number", async (_, patch, inbox, name, dot) => {
  Object.assign(news.inbox, inbox);
  await show(patch);
  expect(list()).toEqual({ name, dot, text: "" });
  press("list");
  expect(list(), "open, the list says it itself").toEqual({ name: "Bot list", dot: false, text: "" });
});

it("says on Automations' own button that one needs the person, and not again on the account", async () => {
  news.automations = true;
  await show();
  expect(button("automations")!.getAttribute("aria-label")).toBe("Automations · Automations need you");
  expect(button("automations")!.querySelector("[data-rail-dot]")).not.toBeNull();
  expect(host.querySelector("[data-account-dot]")).toBeNull();
});

it("keeps the account menu's tools, archived bots among them", async () => {
  await show({ bots: [bot("payables"), bot("old", { hidden: true })] });
  await act(async () => { host.querySelector("[data-sidebar-account]")!.closest("button")!.click(); });
  const menu = document.querySelector('[role="menu"]')!.textContent!;
  for (const words of ["Automations", "Team map", "Published apps", "Archived bots", "Settings"]) expect(menu).toContain(words);
});

it("has every place of the first-use tour that is not in the chat", async () => {
  await show();
  const anchors = TOUR_STEPS.map((step) => step.anchor).filter((anchor) => anchor === "tools" || anchor?.startsWith("nav-"));
  expect(anchors.length).toBe(3);
  for (const anchor of [...anchors, "team-tools"]) expect(host.querySelector(`[data-tour="${anchor}"]`), anchor!).not.toBeNull();
});

it("has the page's notices start beside it, not over it", async () => {
  await show();
  expect(document.documentElement.style.getPropertyValue("--rail-beside")).toBe("56px");
  act(() => root.unmount());
  expect(document.documentElement.style.getPropertyValue("--rail-beside")).toBe("");
  root = createRoot(host);
});
