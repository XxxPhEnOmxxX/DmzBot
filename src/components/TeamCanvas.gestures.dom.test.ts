// @vitest-environment happy-dom
import { createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { AppState, Bot } from "@/state/store";

const fixture = vi.hoisted(() => {
  let value: { state: AppState; dispatch: () => void } | null = null;
  const listeners = new Set<() => void>();
  return {
    get value() { return value!; },
    set(state: AppState) { value = { state, dispatch: () => {} }; for (const listener of listeners) listener(); },
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
  };
});

async function fakeApi(path: string) {
  if (path.startsWith("/.well-known/dmzbot/environment")) return { environmentId: "fixture" };
  if (path.startsWith("/api/team-map")) return { collaborations: [], queued: [], running: [] };
  if (path.startsWith("/api/computers/frames")) return { computers: [], configured: true, available: true, now: Date.now() };
  if (path.startsWith("/api/team-computers")) return { computers: [], configured: true };
  return {};
}

vi.mock("@/lib/use-org-view", () => ({ useOrgView: () => orgView }));
const orgView = vi.hoisted(() => ({ version: 1, structure: false, reach: "open", movable: [] as unknown[], units: ["Sales", "Ops"].map((id) => ({ id, parentId: null, name: id, label: "", defaultLevel: "chat", manages: true })) }));
vi.mock("@/state/store", async (original) => {
  const actual = await original<typeof import("@/state/store")>();
  const { useSyncExternalStore } = await import("react");
  return { ...actual, api: fakeApi, useStore: () => useSyncExternalStore(fixture.subscribe, () => fixture.value) };
});
vi.mock("@/state/api", async (original) => ({ ...await original<object>(), api: fakeApi }));
vi.mock("@/lib/use-permission", async (importOriginal) => ({ ...await importOriginal<typeof import("@/lib/use-permission")>(), useCan: () => true }));

const { initialState } = await import("@/state/store");
const { TeamMapPage } = await import("./TeamMapPage");

const bot = (id: string, section: string): Bot => ({
  id, threadId: `thread-${id}`, name: id, title: "", description: "", notifications: false, color: "green", unread: false,
  modelSelection: { instanceId: "fixture", model: "model" }, tasks: [{ threadId: `thread-${id}`, title: "Task", createdAt: 1 }], messages: [], unitId: section,
} as Bot);

const LAYOUT = "dmz-team-canvas:fixture";
const elementRect = HTMLElement.prototype.getBoundingClientRect;
const resizeCallbacks = new Set<() => void>();
class FixtureResizeObserver {
  constructor(private readonly callback: () => void) {}
  observe() { resizeCallbacks.add(this.callback); }
  unobserve() {}
  disconnect() { resizeCallbacks.delete(this.callback); }
}
let container: HTMLDivElement, root: Root, size: { width: number; height: number };
let rects: Map<Element, DOMRect>, captured: Set<number>, stored: Map<string, string>;

const find = (selector: string) => container.querySelector<HTMLElement>(selector)!;
const canvas = () => find("[data-team-canvas]");
const arrange = (team: string) => find(`[data-arrange-team="${team}"]`);
const settle = async () => { for (let task = 0; task < 5; task++) await new Promise((resolve) => setTimeout(resolve, 1)); };
function view() {
  const [x, y, scale] = [...find("[data-canvas-world]").style.transform.matchAll(/-?[\d.]+(?:e-?\d+)?/g)].map(([value]) => Number(value));
  return { x: x!, y: y!, scale: scale! };
}
function spot(team: string) {
  const { left, top } = find(`section[data-team-key="${team}"]`).style;
  return { x: parseFloat(left), y: parseFloat(top) };
}
const saved = () => JSON.parse(stored.get(LAYOUT)!) as Record<string, { x: number; y: number }>;
function near(actual: Record<string, number>, expected: Record<string, number>) {
  for (const [key, value] of Object.entries(expected)) expect(actual[key], key).toBeCloseTo(value, 4);
}
async function press(target: HTMLElement, key: string, extra: KeyboardEventInit = {}) {
  const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...extra });
  target.dispatchEvent(event);
  await settle();
  return event;
}
async function pointer(target: Element, type: string, x: number, y: number, extra: PointerEventInit = {}) {
  target.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 1, isPrimary: true, button: 0, buttons: type === "pointerup" ? 0 : 1, clientX: x, clientY: y, ...extra }));
  await settle();
}
async function wheel(target: Element, init: WheelEventInit & { clientX?: number; clientY?: number }) {
  const event = new WheelEvent("wheel", { bubbles: true, cancelable: true, ...init });
  for (const key of ["clientX", "clientY", "ctrlKey"] as const) if (init[key] !== undefined) Object.defineProperty(event, key, { value: init[key] });
  target.dispatchEvent(event);
  await settle();
  return event;
}
async function resize(width: number, height: number) {
  size = { width, height };
  for (const callback of resizeCallbacks) callback();
  await settle();
}

beforeEach(async () => {
  size = { width: 1200, height: 800 };
  rects = new Map();
  captured = new Set();
  vi.stubGlobal("ResizeObserver", FixtureResizeObserver);
  HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement) {
    return rects.get(this) ?? (this.matches("[data-team-canvas]") ? new DOMRect(0, 0, size.width, size.height) : elementRect.call(this));
  };
  Object.assign(HTMLElement.prototype, {
    setPointerCapture: (id: number) => { captured.add(id); },
    releasePointerCapture: (id: number) => { captured.delete(id); },
    hasPointerCapture: (id: number) => captured.has(id),
  });
  stored = new Map([[LAYOUT, JSON.stringify({ Ops: { x: 1500, y: 60 } })]]);
  vi.stubGlobal("localStorage", { getItem: (key: string) => stored.get(key) ?? null, setItem: (key: string, value: string) => stored.set(key, value) });
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  fixture.set({ ...initialState, bots: [bot("ana", "Sales"), bot("ben", "Sales"), bot("cy", "Ops")], sections: ["Sales", "Ops"] });
  root.render(createElement(TeamMapPage));
  await vi.waitFor(() => expect(find("[data-canvas-world]").style.visibility).not.toBe("hidden"));
  await settle();
});
afterEach(() => {
  root.unmount();
  container.remove();
  HTMLElement.prototype.getBoundingClientRect = elementRect;
  for (const key of ["setPointerCapture", "releasePointerCapture", "hasPointerCapture"]) Reflect.deleteProperty(HTMLElement.prototype, key);
  resizeCallbacks.clear();
  vi.unstubAllGlobals();
});

it.each([["ArrowLeft", 60, 0], ["ArrowRight", -60, 0], ["ArrowUp", 0, 60], ["ArrowDown", 0, -60]] as const)("%s on the canvas moves the view by 60, and by nothing from a card in it", async (key, x, y) => {
  const before = view();
  await press(find('[data-bot-id="ana"]'), key);
  expect(view()).toEqual(before);
  expect((await press(canvas(), key)).defaultPrevented).toBe(true);
  near(view(), { x: before.x + x, y: before.y + y, scale: before.scale });
});

it("+, = and - zoom about the middle, stop at their ends, and 0 shows it all again", async () => {
  const opened = view(), about = (scale: number) => ({ x: 600 - (600 - opened.x) * scale / opened.scale, y: 400 - (400 - opened.y) * scale / opened.scale, scale });
  expect(opened.scale).toBeLessThan(1);
  await press(canvas(), "+");
  near(view(), about(opened.scale * 1.2));
  await press(canvas(), "-");
  near(view(), opened);
  await press(canvas(), "=");
  near(view(), about(opened.scale * 1.2));
  for (let step = 0; step < 12; step++) await press(canvas(), "+");
  expect(view().scale).toBe(1.5);
  for (let step = 0; step < 12; step++) await press(canvas(), "-");
  expect(view().scale).toBe(0.3);
  await press(canvas(), "0");
  near(view(), opened);
});

it("the buttons zoom as the keys do", async () => {
  const opened = view(), click = async (label: string) => { find(`[aria-label="${label}"]`).click(); await settle(); };
  await click("Zoom in");
  expect(view().scale).toBeCloseTo(opened.scale * 1.2, 6);
  await click("Zoom out");
  near(view(), opened);
  await press(canvas(), "ArrowLeft");
  await click("Fit groups to view");
  near(view(), opened);
});

it("the arrows on a department move it by 10, or 40 with Shift, and keep where it went", async () => {
  const before = spot("Ops"), key = (name: string, shiftKey = false) => press(arrange("Ops"), name, { shiftKey });
  await key("ArrowLeft");
  expect(spot("Ops")).toEqual({ x: before.x - 10, y: before.y });
  await key("ArrowDown", true);
  expect(spot("Ops")).toEqual({ x: before.x - 10, y: before.y + 40 });
  await key("ArrowRight", true);
  await key("ArrowUp");
  expect(spot("Ops")).toEqual({ x: before.x + 30, y: before.y + 30 });
  expect(saved().Ops).toEqual({ x: before.x + 30, y: before.y + 30 });
});

it.each([
  ["left", new DOMRect(-50, 100, 40, 20), 66, 0], ["right", new DOMRect(1190, 100, 40, 20), -46, 0],
  ["top", new DOMRect(100, -30, 40, 20), 0, 46], ["bottom", new DOMRect(100, 750, 40, 20), 0, -40], ["inside", new DOMRect(100, 100, 40, 20), 0, 0],
] as const)("brings what Tab reaches past the %s into view, and what a pointer focuses stays put", async (_side, rect, x, y) => {
  const target = arrange("Ops"), before = view(), focus = async () => { target.dispatchEvent(new FocusEvent("focusin", { bubbles: true })); await settle(); };
  rects.set(target, rect);
  await press(canvas(), "Tab");
  await pointer(target, "pointerdown", 5, 5);
  await pointer(target, "pointerup", 5, 5);
  await focus();
  expect(view()).toEqual(before);
  await press(canvas(), "Tab");
  await focus();
  near(view(), { x: before.x + x, y: before.y + y, scale: before.scale });
});

it("keeps its middle when the page is resized, and fits when it had no size", async () => {
  const before = view();
  await resize(1000, 900);
  near(view(), { x: before.x - 100, y: before.y + 50, scale: before.scale });
  await resize(0, 0);
  await press(canvas(), "ArrowLeft");
  await resize(1200, 800);
  near(view(), before);
});

it("puts the bot whose settings are open in the middle when the page is resized", async () => {
  fixture.set({ ...fixture.value.state, selectedId: "ana", settingsOpen: true });
  await settle();
  const before = view();
  rects.set(find('[data-bot-id="ana"]'), new DOMRect(100, 200, 200, 80));
  await resize(1000, 800);
  near(view(), { x: before.x + 300, y: before.y + 160, scale: before.scale });
});

it("the wheel moves the view, zooms at the pointer with Ctrl, and is left to an open menu", async () => {
  const before = view();
  expect((await wheel(canvas(), { deltaX: 30, deltaY: 45 })).defaultPrevented).toBe(true);
  near(view(), { x: before.x - 30, y: before.y - 45, scale: before.scale });
  await wheel(canvas(), { deltaY: 2, deltaMode: 1 });
  near(view(), { x: before.x - 30, y: before.y - 77, scale: before.scale });
  const moved = view(), scale = moved.scale * Math.exp(0.6);
  await wheel(canvas(), { deltaY: -100, ctrlKey: true, clientX: 300, clientY: 200 });
  near(view(), { x: 300 - (300 - moved.x) * scale / moved.scale, y: 200 - (200 - moved.y) * scale / moved.scale, scale });
  const zoomed = view(), menu = find('section[data-team-key="Ops"] details');
  menu.setAttribute("open", "");
  expect((await wheel(menu.querySelector("button")!, { deltaY: 45 })).defaultPrevented).toBe(false);
  expect(view()).toEqual(zoomed);
});

it("a drag starts at 5 pixels, and only then takes the pointer", async () => {
  const before = view();
  await pointer(canvas(), "pointerdown", 100, 100);
  await pointer(canvas(), "pointermove", 104, 100);
  expect([view(), captured.size]).toEqual([before, 0]);
  await pointer(canvas(), "pointermove", 103, 104);
  near(view(), { x: before.x + 3, y: before.y + 4 });
  expect(captured.has(1)).toBe(true);
  await wheel(canvas(), { deltaY: 45 });
  await pointer(canvas(), "pointermove", 900, 900, { pointerId: 2 });
  await pointer(canvas(), "pointerup", 900, 900, { pointerId: 2 });
  near(view(), { x: before.x + 3, y: before.y + 4 });
  await pointer(canvas(), "pointermove", 110, 120);
  near(view(), { x: before.x + 10, y: before.y + 20 });
  await pointer(canvas(), "pointerup", 110, 120);
  expect(captured.size).toBe(0);
  await pointer(canvas(), "pointermove", 300, 300);
  near(view(), { x: before.x + 10, y: before.y + 20 });
  await wheel(canvas(), { deltaY: 45 });
  near(view(), { x: before.x + 10, y: before.y - 25 });
});

it("another button starts no drag, nor does a press on a department's own space", async () => {
  const before = view();
  await pointer(canvas(), "pointerdown", 100, 100, { button: 2 });
  await pointer(canvas(), "pointermove", 200, 200);
  await pointer(find('section[data-team-key="Ops"]'), "pointerdown", 100, 100);
  await pointer(canvas(), "pointermove", 200, 200);
  expect(view()).toEqual(before);
});

it("a department follows the pointer at the view's scale and is kept where it is dropped", async () => {
  const before = spot("Ops"), at = view(), handle = arrange("Ops"), kept = stored.get(LAYOUT);
  await pointer(handle, "pointerdown", 100, 100);
  await pointer(handle, "pointermove", 160, 130);
  near(spot("Ops"), { x: before.x + 60 / at.scale, y: before.y + 30 / at.scale });
  expect(stored.get(LAYOUT)).toBe(kept);
  await pointer(handle, "pointerup", 170, 140);
  near(saved().Ops!, { x: before.x + 70 / at.scale, y: before.y + 40 / at.scale });
  near(spot("Ops"), saved().Ops!);
});

it.each([
  ["Escape", (target: HTMLElement) => press(target, "Escape")],
  ["the browser cancelling it", (target: HTMLElement) => pointer(target, "pointercancel", 200, 200)],
  ["losing the pointer", (target: HTMLElement) => pointer(target, "lostpointercapture", 200, 200)],
  ["a button let go outside the page", (target: HTMLElement) => pointer(target, "pointermove", 200, 200, { buttons: 0 })],
] as const)("%s puts back what was being dragged", async (_how, cancel) => {
  const before = { view: view(), spot: spot("Ops"), kept: stored.get(LAYOUT) };
  for (const target of [canvas(), arrange("Ops")]) {
    await pointer(target, "pointerdown", 100, 100);
    await pointer(target, "pointermove", 200, 200);
    expect({ view: view(), spot: spot("Ops") }).not.toEqual({ view: before.view, spot: before.spot });
    await cancel(target);
    await pointer(target, "pointermove", 300, 300);
    await pointer(target, "pointerup", 300, 300);
    expect({ view: view(), spot: spot("Ops"), kept: stored.get(LAYOUT) }).toEqual(before);
  }
});

it("a press that leaves the canvas before it became a drag is over", async () => {
  const before = view();
  await pointer(canvas(), "pointerdown", 100, 100);
  await pointer(canvas(), "pointerout", 101, 100, { relatedTarget: document.body });
  await pointer(canvas(), "pointermove", 200, 200);
  expect(view()).toEqual(before);
});

it("a drag is not also a click, and the click after it is", async () => {
  const handle = arrange("Ops"), clicks = vi.fn(), send = (type: string, x: number) => handle.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 1, isPrimary: true, button: 0, buttons: type === "pointerup" ? 0 : 1, clientX: x, clientY: 100 }));
  handle.addEventListener("click", clicks);
  send("pointerdown", 100); send("pointerup", 102); handle.click();
  expect(clicks).toHaveBeenCalledTimes(1);
  await settle();
  send("pointerdown", 100); send("pointermove", 200); send("pointerup", 200); handle.click();
  expect(clicks).toHaveBeenCalledTimes(1);
  send("pointerdown", 100); send("pointermove", 200); send("pointerup", 200);
  await settle();
  handle.click();
  expect(clicks).toHaveBeenCalledTimes(2);
});

it("Alt+arrows order a card's members, whoever was a Chief among them", async () => {
  fixture.set({ ...fixture.value.state, bots: [{ ...bot("ana", "Sales"), chiefOfStaff: true }, bot("ben", "Sales"), bot("cy", "Ops")] });
  await settle();
  const order = () => [...container.querySelectorAll<HTMLElement>('section[data-team-key="Sales"] [data-bot-id]')].map((card) => card.dataset.botId);
  expect(order()).toEqual(["ana", "ben"]);
  await press(find('[data-bot-id="ana"]'), "ArrowDown", { altKey: true });
  expect(order()).toEqual(["ben", "ana"]);
});
