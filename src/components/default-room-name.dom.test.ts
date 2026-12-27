// @vitest-environment happy-dom
// The all-team room is stored as "Everyone"; search results and the moved-room announcement name it as the sidebar
// does, in the viewer's language (2026-12-26-05).
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Group } from "@/state/store";

const fixture = vi.hoisted(() => ({
  hits: [{ threadId: "team-main", messageId: "m1", groupId: "team", name: "Everyone", task: "New task", at: 1, role: "bot", kind: "text", snippet: "launch notes", matchStart: 0, matchLength: 6, onActivePath: true }],
  groups: [
    { id: "team", threadId: "team-main", name: "Everyone", defaultKind: "team", memberIds: [], messages: [] },
    { id: "other", threadId: "other-main", name: "Launch", memberIds: [], messages: [] },
  ],
}));

vi.mock("@/state/store", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/state/store")>();
  return {
    ...original,
    api: vi.fn(async () => ({ hits: fixture.hits })),
    useStore: () => ({ state: { ...original.initialState, bots: [], groups: fixture.groups }, dispatch: vi.fn() }),
  };
});
vi.mock("@/state/store-select", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/state/store-select")>();
  const { initialState } = await import("@/state/store");
  return { ...original, useStoreSelector: (pick: (state: object) => unknown) => pick({ ...initialState, groups: fixture.groups }) };
});
vi.mock("@/state/store-ref", () => ({ useStoreRef: () => ({ state: () => ({}), dispatch: vi.fn() }) }));
vi.mock("./bot-sections", async (importOriginal) => ({ ...await importOriginal<typeof import("./bot-sections")>(), useMayMoveBots: () => true }));

const { loadLocale, setLocale } = await import("@/lib/i18n");
const { SearchResults } = await import("./SearchResults");
const { CommandPalette, openCommandPalette } = await import("./CommandPalette");
const { useSidebarRoomDrag } = await import("./SidebarRoomDrag");

let host: HTMLDivElement;
let root: Root;
beforeEach(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({})));
  await loadLocale("pt-br");
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
  setLocale("en");
});
const debounce = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 400)));
const expectTranslated = (text: string) => {
  expect(text).toContain("Todos");
  expect(text).toContain("Conversa sem título");
  expect(text).not.toContain("Everyone");
  expect(text).not.toContain("New task");
};

it("names it in the sidebar's message results", async () => {
  act(() => root.render(createElement(SearchResults, { query: "launch", onLanded: () => {} })));
  await debounce();
  expectTranslated(host.textContent!);
});

it("names it in the command palette's message results", async () => {
  act(() => root.render(createElement(CommandPalette)));
  act(() => openCommandPalette());
  const input = document.querySelector<HTMLInputElement>('[role="dialog"] input')!;
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "launch");
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await debounce();
  expectTranslated(document.querySelector('[role="dialog"]')!.textContent!);
});

it("names it when the keyboard moves it", () => {
  const announce = vi.fn();
  function Rows() {
    const drag = useSidebarRoomDrag({ dispatch: vi.fn(), announce, enabled: true, groups: fixture.groups as unknown as Group[] });
    drag.list(fixture.groups);
    return drag.wrap("team", createElement("div", { "data-sidebar-group-row": "team" }, createElement("button")));
  }
  act(() => root.render(createElement(Rows)));
  act(() => { host.querySelector("button")!.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", altKey: true, bubbles: true })); });
  expect(announce).toHaveBeenCalledWith(expect.stringContaining("Todos"));
});
