// @vitest-environment happy-dom
// A person's own folders in the sidebar (2026-12-13-11, D1): drawn over the departments, theirs to rename and delete.
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Bot } from "@/state/store";

vi.mock("@/lib/analytics", () => ({ track: vi.fn() }));
vi.mock("@/identity/use-identity", async (original) => {
  const state = { status: "server", me: { person: { id: "p1", email: "me@example.com" }, permissions: [] } };
  return { ...await original<typeof import("@/identity/use-identity")>(), useIdentity: () => state, currentIdentity: () => state };
});

const { Sidebar } = await import("./Sidebar");
const { BotEditorStore, initialState } = await import("@/state/store");
const { forgetMyFoldersForTests } = await import("@/lib/use-my-folders");
const { setLocale } = await import("@/lib/i18n");

const bot = (id: string, extra: Partial<Bot> = {}): Bot => ({
  id, name: id[0]!.toUpperCase() + id.slice(1), threadId: `${id}-t`, title: "", description: "", color: "green", unread: false,
  notifications: true, messages: [], modelSelection: { instanceId: "test", model: "test" },
  tasks: [{ threadId: `${id}-t`, title: "Chat", createdAt: 1 }], ...extra,
});
const dispatch = vi.fn();
let host: HTMLDivElement;
let root: Root;
let saved: unknown[] = [];

beforeEach(() => {
  forgetMyFoldersForTests();
  dispatch.mockReset();
  localStorage.clear();
  saved = [];
  setLocale("en");
  vi.stubGlobal("fetch", async (path: string, init?: RequestInit) => {
    if (!String(path).endsWith("/api/me/folders")) return new Promise(() => {});
    if (init?.method === "PUT") saved.push(JSON.parse(String(init.body)));
    return new Response(JSON.stringify({ folders: [{ name: "Work", bots: ["bea"], rooms: [] }, { name: "Empty", bots: [], rooms: [] }] }), { status: 200, headers: { "content-type": "application/json" } });
  });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  flushSync(() => root.unmount());
  host.remove();
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});

const sections = () => [...document.querySelectorAll<HTMLElement>("[data-sidebar-section-id]")].map((section) => ({
  title: section.querySelector("[data-section]")?.textContent?.trim() ?? "",
  bots: [...section.querySelectorAll<HTMLElement>("[data-sidebar-bot-row]")].map((row) => row.dataset.sidebarBotRow),
}));

it("draws no department: its bots, its Chief and its rooms are in the plain lists, under no heading of its own", async () => {
  const bots = [bot("atlas", { section: "Sales" }), bot("bea", { section: "Sales" }), bot("cleo", { section: "Sales", chiefOfStaff: true }), bot("dodo", { chiefOfStaff: true })];
  const groups = [{ id: "standup", threadId: "standup-t", name: "Standup", memberIds: ["atlas"], section: "Sales", messages: [], defaultResponder: { kind: "mentions" as const }, bulletin: "", unread: false, createdAt: 1 }];
  flushSync(() => root.render(createElement(BotEditorStore, {
    value: { state: { ...initialState, connected: true, bots, groups, sections: ["Sales"], selectedId: "atlas" }, dispatch,
      flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} },
    children: createElement(Sidebar, { open: true, onClose: () => {} }),
  })));
  await vi.waitFor(() => expect(sections().map((section) => section.title)).toContain("Work"));
  const titles = sections().map((section) => section.title);
  expect(titles).not.toContain("Sales");
  expect(sections().find((section) => section.title === "Work")!.bots).toEqual(["bea"]);
  expect(sections().find((section) => section.title === "Empty")!.bots).toEqual([]);
  expect(sections().flatMap((section) => section.bots)).toEqual(expect.arrayContaining(["atlas", "cleo"]));
  expect(document.body.textContent).toContain("Standup");
  expect(document.querySelector("[data-sidebar-bot-row=dodo]")).not.toBeNull();
  expect(saved).toEqual([]);
});

it("offers on a folder's menu only what a folder is: rename and delete, and deleting it moves no bot", async () => {
  const bots = [bot("atlas"), bot("bea", { section: "Sales" })];
  flushSync(() => root.render(createElement(BotEditorStore, {
    value: { state: { ...initialState, connected: true, bots, sections: ["Sales"], selectedId: "atlas" }, dispatch,
      flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} },
    children: createElement(Sidebar, { open: true, onClose: () => {} }),
  })));
  await vi.waitFor(() => expect(sections().map((section) => section.title)).toContain("Work"));
  const header = [...document.querySelectorAll<HTMLElement>("[data-section]")].find((element) => element.textContent?.trim() === "Work")!;
  flushSync(() => header.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true })));
  const menu = document.querySelector('[role="menu"][aria-label="Work"]')!;
  expect([...menu.querySelectorAll('[role="menuitem"]')].map((item) => item.textContent)).toEqual(["Rename folder", "Delete folder"]);
  flushSync(() => menu.querySelector<HTMLElement>("[data-team-delete]")!.click());
  expect(document.body.textContent).toContain("Your bots and rooms stay. Only your folder goes.");
  flushSync(() => [...document.querySelectorAll("button")].find((button) => button.textContent === "Delete folder" && !button.closest('[role="menu"]'))!.click());
  await vi.waitFor(() => expect(saved).toEqual([{ folders: [{ name: "Empty", bots: [], rooms: [] }] }]));
  expect(dispatch.mock.calls.map(([action]) => action.type)).not.toContain("updateBot");
});
