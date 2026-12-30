// @vitest-environment happy-dom
import { createElement as h, useState } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { setLocale } from "@/lib/i18n";
import type { StudioLook } from "@/lib/studio/detail";
import type { StudioTree } from "@/lib/studio/tree";
import { initialState, StoreContext, type Action, type AppState } from "@/state/store";

const api = vi.hoisted(() => vi.fn());
vi.mock("@/state/api", async (original) => ({ ...await original<typeof import("@/state/api")>(), api }));
const { useWorkViews, WorkViews } = await import("./StudioViews");

const tree = { nodes: new Map([["company", { id: "company", kind: "company" }], ["company/unit:u", { id: "unit:u", kind: "unit" }], ["company/unit:u/bot:a", { id: "bot:a", kind: "bot" }], ["company/bot:b", { id: "bot:b", kind: "bot" }]]) } as unknown as StudioTree;
const bots = [{ id: "a", name: "Billing" }, { id: "b", name: "Stock" }];
let container: HTMLDivElement, root: Root, dispatched: Action[], lines: Record<string, number>, choose: (look: StudioLook) => void, offered: readonly string[];
const settle = async () => { for (let i = 0; i < 6; i++) await new Promise((resolve) => setTimeout(resolve, 0)); flushSync(() => {}); };
const paths = () => api.mock.calls.map(([path]) => path as string);

function Page({ selected, chatOpen }: { selected: string | null; chatOpen: boolean }) {
  const [look, setLook] = useState<StudioLook>("structure");
  const works = useWorkViews({ shown: true, tree, look, bots, selected });
  choose = setLook;
  offered = works.looks;
  return h(WorkViews, { works, chatOpen, children: h("p", null, "the map") });
}
const draw = async (singleLine: boolean, selected: string | null = null, chatOpen = false) => {
  const state = { ...initialState, config: { features: { singleLine } } as AppState["config"] };
  flushSync(() => root.render(h(StoreContext.Provider, { value: { state, dispatch: (action: Action) => dispatched.push(action) } as never }, h(Page, { selected, chatOpen }))));
  await settle();
};
const look = async (next: StudioLook) => { flushSync(() => choose(next)); await settle(); };

beforeEach(() => {
  setLocale("en");
  lines = { a: 1, b: 0 };
  dispatched = [];
  api.mockReset().mockImplementation(async (path: string) => {
    const bot = /^\/api\/bots\/(\w+)\/lines\?/.exec(path)?.[1];
    if (bot) return { lines: Array.from({ length: lines[bot]! }, () => ({ id: "l", origin: "contact", label: null, name: "Carla", mine: false, sessions: 1, status: null, blocked: null, paused: false, taken: null, handedOn: [], since: 1 })), total: lines[bot] };
    if (path.includes("/demands")) return { demands: [], total: 0 };
    return { line: { id: "l", origin: "contact", label: null, name: "Carla", status: null, blocked: null, paused: false, taken: null }, sessions: [], notes: "", session: null, messages: [], earlier: null, can: [] };
  });
  container = document.body.appendChild(document.createElement("div"));
  root = createRoot(container);
});
afterEach(() => { flushSync(() => root.unmount()); container.remove(); });

it("offers neither view and asks nothing while the single line is off", async () => {
  await draw(false);
  await look("demands");
  expect(offered).toEqual([]);
  expect(container.textContent).toBe("the map");
  expect(api).not.toHaveBeenCalled();
});

it("offers operation only where a bot in focus has a line", async () => {
  await draw(true);
  expect(offered).toEqual(["demands", "operation"]);
  await draw(true, "company/bot:b");
  expect(offered).toEqual(["demands"]);
  await draw(true, "company/unit:u");
  expect(offered).toEqual(["demands", "operation"]);
  lines = { a: 0, b: 0 };
  await draw(true);
  expect(offered).toEqual(["demands"]);
});

it("reads the board of the node in focus, in the map's place", async () => {
  await draw(true, "company/unit:u");
  await look("demands");
  expect(paths()).toContain("/api/org/units/u/demands?page=0");
  expect(container.textContent).not.toContain("the map");
});

it("puts an opened line where the chat would be, closing the chat", async () => {
  await draw(true, null, false);
  await look("operation");
  flushSync(() => container.querySelector<HTMLButtonElement>("[data-line] button")!.click());
  await settle();
  expect(container.querySelector("[data-line-pane]")).not.toBeNull();
  expect(dispatched).toEqual([]);
  await draw(true, null, true);
  expect(container.querySelector("[data-line-pane]")).toBeNull();
  flushSync(() => container.querySelector<HTMLButtonElement>("[data-line] button")!.click());
  expect(dispatched).toEqual([{ type: "showStudio" }]);
});
