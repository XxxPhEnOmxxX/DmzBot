// @vitest-environment happy-dom
// The team map offers adding and managing teams only to who /api/identity/me has confirmed holds bots.manage.
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const held = vi.hoisted(() => ({ manage: null as boolean | null, canvas: [] as boolean[] }));
vi.mock("@/lib/use-permission", async (original) => ({ ...await original<typeof import("@/lib/use-permission")>(), useCan: () => held.manage }));
vi.mock("./TeamCanvas", () => ({ TeamCanvas: ({ canManage }: { canManage: boolean }) => { held.canvas.push(canManage); return null; } }));
const { initialState, StoreContext } = await import("@/state/store");
const { TeamMapPage } = await import("./TeamMapPage");
const { setLocale, t } = await import("@/lib/i18n");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root;
let host: HTMLDivElement;
beforeEach(() => {
  setLocale("en");
  held.canvas = [];
  host = document.createElement("div");
  root = createRoot(host);
  vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>(() => {})));
});
afterEach(() => { act(() => root.unmount()); vi.unstubAllGlobals(); });

const draw = (manage: boolean | null) => {
  held.manage = manage;
  act(() => root.render(createElement(StoreContext.Provider, { value: { state: initialState, dispatch: vi.fn() } as never }, createElement(TeamMapPage))));
  return { add: host.querySelector(`summary[aria-label="${t("canvas.addToMap")}"]`), canManage: held.canvas.at(-1) };
};

describe("the team map", () => {
  it.each([["before /me answers", null], ["to who may not manage bots", false]] as const)("offers no management %s", (_when, manage) => {
    const shown = draw(manage);
    expect(shown.add).toBeNull();
    expect(shown.canManage).toBe(false);
  });

  it("offers it once the permission is confirmed", () => {
    const shown = draw(true);
    expect(shown.add).not.toBeNull();
    expect(shown.canManage).toBe(true);
  });
});
