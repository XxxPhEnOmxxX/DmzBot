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
    if (path.startsWith("/api/webhooks")) return { webhooks: [], attempts: [], ingress: { available: true } };
    return path.startsWith("/api/routines") ? { routines: [], runs: [] } : { channels: [], ingress: { available: true } };
  },
}));
vi.mock("@/lib/use-org-view", () => ({ useOrgView: () => null }));
vi.mock("@/lib/use-permission", () => ({ useCan: () => false }));
vi.mock("@/lib/thread-preferences", () => ({ useShowThreads: () => false }));
const { TriggersPage } = await import("./TriggersPage");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement, root: Root;
beforeEach(() => {
  fixture.dispatch.mockReset(); fixture.calls.length = 0;
  fixture.state = { hydrated: true, bots: [], selectedId: "", routines: [], webhooks: [], routineRuns: [], webhookAttempts: [], routinesLoadState: "ready" };
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); document.body.replaceChildren(); });

const show = () => act(async () => root.render(createElement(TriggersPage, { onBack: () => {}, onOpenRoom: () => {} })));

it("says the automations could not be loaded, not that there are none, and reads them again on Try again", async () => {
  fixture.state.routinesLoadState = "error";
  await show();
  expect(container.querySelector("[data-load-failed]")?.textContent).toContain("Couldn't refresh routines");
  expect(container.querySelector("[data-automations-filter-empty]")).toBeNull();
  expect(container.querySelector("[data-automations-empty]")).toBeNull();
  const retry = [...container.querySelectorAll<HTMLButtonElement>("[data-load-failed] button")].find((one) => one.textContent === "Try again")!;
  await act(async () => retry.click());
  expect(fixture.calls.some((path) => path.startsWith("/api/routines?since="))).toBe(true);
  expect(fixture.dispatch).toHaveBeenCalledWith(expect.objectContaining({ type: "routinesHydrated", routines: [], runs: [] }));
});

it("shows that it is loading, not an empty list, while the first read is on its way", async () => {
  fixture.state.routinesLoadState = "loading";
  await show();
  expect(container.querySelector("[data-automations-loading]")).not.toBeNull();
  expect(container.querySelector("[data-automations-filter-empty]")).toBeNull();
  expect(container.querySelector("[data-automations-empty]")).toBeNull();
});

it("shows the empty state once the read answered with none", async () => {
  await show();
  expect(container.querySelector("[data-automations-empty]")).not.toBeNull();
  expect(container.querySelector("[data-load-failed], [data-automations-loading]")).toBeNull();
});

it("says the webhooks could not be loaded, not that there are none, and reads them again on Try again", async () => {
  fixture.state.webhooksLoadState = "error";
  await show();
  expect(container.querySelector("[data-load-failed]")?.textContent).toContain("Couldn't load this.");
  expect(container.querySelector("[data-automations-empty], [data-automations-filter-empty]")).toBeNull();
  await act(async () => container.querySelector<HTMLButtonElement>("[data-load-failed] button")!.click());
  expect(fixture.calls).toContain("/api/webhooks");
  expect(fixture.dispatch).toHaveBeenCalledWith(expect.objectContaining({ type: "webhooksHydrated", webhooks: [] }));
});

it("shows that it is loading while the webhooks are still on their way", async () => {
  fixture.state.webhooksLoadState = "loading";
  await show();
  expect(container.querySelector("[data-automations-loading]")).not.toBeNull();
  expect(container.querySelector("[data-automations-empty]")).toBeNull();
});
