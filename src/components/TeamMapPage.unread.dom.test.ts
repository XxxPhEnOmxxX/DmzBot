// @vitest-environment happy-dom
// The team map offers adding and managing teams only to who /api/identity/me has confirmed holds bots.manage.
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const held = vi.hoisted(() => ({ manage: null as boolean | null, canvas: [] as boolean[] }));
vi.mock("@/lib/use-org-view", () => ({ useOrgView: () => orgView }));
const orgView = vi.hoisted(() => ({ version: 1, structure: false, reach: "open", movable: [] as unknown[], units: ["Sales", "Ops"].map((id) => ({ id, parentId: null, name: id, label: "", defaultLevel: "chat", manages: true })) }));
vi.mock("@/lib/use-permission", async (original) => ({ ...await original<typeof import("@/lib/use-permission")>(), useCan: () => held.manage }));
vi.mock("./TeamCanvas", () => ({ TeamCanvas: ({ onMemory }: { onMemory: (key: string, label: string) => unknown }) => { held.canvas.push(Boolean(onMemory("", "No group"))); return null; } }));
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

  it("writes only to bots the person may talk to, and counts only those", () => {
    held.manage = false;
    const bot = (id: string, over: object = {}) => ({ id, threadId: `${id}-t`, name: id, title: "", description: "", color: "green", notifications: true, unread: false, messages: [], unitId: "Ops", modelSelection: { instanceId: "x", model: "y" }, ...over });
    const bots = [bot("Atlas"), bot("Bea"), bot("Vault", { settingsOnly: true }), bot("Peek", { yourAccess: "view" })];
    document.body.append(host);
    act(() => root.render(createElement(StoreContext.Provider, { value: { state: { ...initialState, bots }, dispatch: vi.fn() } as never }, createElement(TeamMapPage))));
    const box = host.querySelector<HTMLTextAreaElement>(`textarea[aria-label="${t("mapComposer.label")}"]`)!;
    const type = (value: string) => act(() => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(box, value);
      box.setSelectionRange(value.length, value.length);
      box.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const sendTitle = () => host.querySelector(`button[aria-label="${t("mapComposer.send")}"]`)!.getAttribute("title");
    type("@");
    const picker = document.body.textContent!;
    expect(picker).toContain("Atlas");
    expect(document.querySelector("[data-mention-index]")!.parentElement!.textContent).not.toMatch(/Vault|Peek/);
    for (const tag of ["@everyone ", "@Ops "]) { type(tag); expect(sendTitle()).toBe(t("mapComposer.sendTo", { count: 2 })); }
    host.remove();
  });

  it("offers it once the permission is confirmed", () => {
    const shown = draw(true);
    expect(shown.add).not.toBeNull();
    expect(shown.canManage).toBe(true);
  });
});
