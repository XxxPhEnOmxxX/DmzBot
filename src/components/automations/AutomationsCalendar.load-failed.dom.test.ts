// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const fixture = vi.hoisted(() => ({ state: {} as Record<string, unknown>, dispatch: vi.fn(), calls: [] as string[] }));
vi.mock("@/state/store", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/state/store")>(),
  useStore: () => ({ state: fixture.state, dispatch: fixture.dispatch }),
}));
vi.mock("@/state/api", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/state/api")>(),
  api: async (path: string) => {
    fixture.calls.push(path);
    return path.startsWith("/api/routines") ? { routines: [], runs: [] } : { calls: [] };
  },
}));
vi.mock("@/lib/limit-resets", () => ({ useEngineLimits: () => [], resetMarkers: () => [] }));
vi.mock("@/lib/thread-preferences", () => ({ useShowThreads: () => false }));
const { AutomationsCalendar } = await import("./AutomationsCalendar");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement, root: Root;
beforeEach(() => {
  fixture.dispatch.mockReset(); fixture.calls.length = 0;
  fixture.state = { hydrated: true, bots: [], groups: [], selectedId: "", routines: [], routineRuns: [], routineRunsSince: null, routinesLoadState: "ready" };
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); document.body.replaceChildren(); });

const show = () => act(async () => root.render(createElement(AutomationsCalendar, { botFilter: "all", onOpenAutomation: () => {}, onOpenRoom: () => {} })));

it("says the routines could not be loaded, not an empty period, and reads them again on Try again", async () => {
  fixture.state.routinesLoadState = "error";
  await show();
  expect(container.querySelector("[data-load-failed]")?.textContent).toContain("Couldn't refresh routines");
  await act(async () => container.querySelector<HTMLButtonElement>("[data-load-failed] button")!.click());
  expect(fixture.calls.some((path) => path.startsWith("/api/routines?since="))).toBe(true);
});

it("shows that it is loading while the first read is on its way", async () => {
  fixture.state.routinesLoadState = "loading";
  await show();
  expect(container.querySelector("[data-calendar-loading]")).not.toBeNull();
});

it("says nothing about loading once read", async () => {
  await show();
  expect(container.querySelector("[data-load-failed], [data-calendar-loading]")).toBeNull();
});
