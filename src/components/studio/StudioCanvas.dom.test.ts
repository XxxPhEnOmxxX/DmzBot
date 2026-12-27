// @vitest-environment happy-dom
import { countBy, renderMark, renderedSince } from "@/testing/render-counts";
import { createElement, memo } from "react";
import { createRoot, type Root } from "react-dom/client";
import { flushSync } from "react-dom";
import { afterEach, beforeEach, expect, it, vi, type Mock } from "vitest";
import { createCamera, MAX_SCALE, type Box, type Camera, type Point } from "@/lib/studio/camera";
import { StudioCanvas } from "./StudioCanvas";

const LEFT = 56, TOP = 20;
const elementRect = HTMLElement.prototype.getBoundingClientRect;
const observers = new Set<() => void>();
class FixtureResizeObserver {
  constructor(private readonly callback: () => void) {}
  observe() { observers.add(this.callback); }
  unobserve() {}
  disconnect() { observers.delete(this.callback); }
}

const box = (x: number, y = 0): Box => ({ x, y, width: 100, height: 40 });
const layout = { boxes: new Map([["payables", box(0)], ["release", box(200)], ["far", box(5000)]]) };
const Node = memo(function Node({ id }: { id: string }) {
  return createElement("button", { "data-studio-node": "", id, onClick: () => clicked(id) });
});

let clicked: Mock<(id: string) => void>, background: Mock<() => void>;
let container: HTMLDivElement, root: Root, camera: Camera, size: { width: number; height: number }, captured: Set<number>;
const canvas = () => container.querySelector<HTMLElement>("[data-studio-canvas]")!;
const world = () => container.querySelector<HTMLElement>("[data-studio-world]")!;
const drawn = () => [...container.querySelectorAll("[data-studio-node]")].map((node) => node.id);
const under = (point: Point) => {
  const { x, y, scale } = camera.get();
  return { x: (point.x - LEFT - x) / scale, y: (point.y - TOP - y) / scale };
};
function near(actual: Point, expected: Point) {
  expect(actual.x).toBeCloseTo(expected.x, 6);
  expect(actual.y).toBeCloseTo(expected.y, 6);
}
function pointer(type: string, x: number, y: number, extra: PointerEventInit & { on?: Element } = {}) {
  const { on = canvas(), ...init } = extra;
  flushSync(() => { on.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 1, isPrimary: true, button: 0, buttons: type === "pointerup" ? 0 : 1, clientX: x, clientY: y, ...init })); });
}
function click(on: Element, detail = 1) {
  flushSync(() => { on.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, detail })); });
}
function wheel(init: WheelEventInit & { clientX?: number; clientY?: number }) {
  const event = new WheelEvent("wheel", { bubbles: true, cancelable: true, ...init });
  for (const key of ["clientX", "clientY", "ctrlKey", "metaKey"] as const) if (init[key] !== undefined) Object.defineProperty(event, key, { value: init[key] });
  flushSync(() => { canvas().dispatchEvent(event); });
  return event;
}

beforeEach(async () => {
  size = { width: 1000, height: 600 };
  captured = new Set();
  clicked = vi.fn();
  background = vi.fn();
  vi.stubGlobal("ResizeObserver", FixtureResizeObserver);
  HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement) {
    return this.matches("[data-studio-canvas]") ? new DOMRect(LEFT, TOP, size.width, size.height) : elementRect.call(this);
  };
  Object.assign(HTMLElement.prototype, {
    setPointerCapture: (id: number) => { captured.add(id); },
    releasePointerCapture: (id: number) => { captured.delete(id); },
    hasPointerCapture: (id: number) => captured.has(id),
  });
  camera = createCamera({ x: 0, y: 0, scale: 1 });
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  flushSync(() => root.render(createElement(StudioCanvas, { camera, layout, onBackgroundClick: background, children: (keys) => keys.map((id) => createElement(Node, { key: id, id })) })));
  await vi.waitFor(() => expect(drawn()).toEqual(["payables", "release"]));
});
afterEach(() => {
  flushSync(() => root.unmount());
  container.remove();
  HTMLElement.prototype.getBoundingClientRect = elementRect;
  vi.unstubAllGlobals();
});

it("moves the layer ten times without drawing a single component", () => {
  const mark = renderMark();
  pointer("pointerdown", 400, 300);
  for (let step = 1; step <= 10; step++) {
    pointer("pointermove", 400 - step * 6, 300 + step * 2);
    expect(world().style.transform).toBe(`translate(${-step * 6}px, ${step * 2}px) scale(1)`);
  }
  pointer("pointerup", 340, 320);
  expect(renderedSince(mark)).toEqual([]);
});

it("draws only what comes into the area, and lets go of what leaves it", () => {
  const mark = renderMark();
  flushSync(() => camera.set({ x: -4800, y: 0, scale: 1 }));
  expect(drawn()).toEqual(["far"]);
  expect(countBy(renderedSince(mark), (entry) => entry.component).get("Node")).toBe(1);
});

it("zooms at the cursor with Ctrl or ⌘ and moves without", () => {
  const cursor = { x: 300, y: 200 };
  const before = under(cursor);
  for (const key of ["ctrlKey", "metaKey"] as const) {
    const scale = camera.get().scale;
    expect(wheel({ deltaY: -20, [key]: true, clientX: cursor.x, clientY: cursor.y }).defaultPrevented).toBe(true);
    expect(camera.get().scale).toBeGreaterThan(scale);
    near(under(cursor), before);
  }
  const { x, y, scale } = camera.get();
  expect(wheel({ deltaX: 12, deltaY: 30 }).defaultPrevented).toBe(true);
  expect(camera.get()).toEqual({ x: x - 12, y: y - 30, scale });
  wheel({ deltaY: 3, deltaMode: 1 });
  expect(camera.get().y).toBe(y - 30 - 48);
});

it("takes one notch of a mouse wheel as one step, however large its delta", () => {
  wheel({ deltaY: -400, ctrlKey: true, clientX: 300, clientY: 200 });
  expect(camera.get().scale).toBeLessThan(1.5);
});

it("pinches at the middle of the two fingers", () => {
  pointer("pointerdown", 300, 300);
  pointer("pointerdown", 500, 300, { pointerId: 2, isPrimary: false });
  const held = under({ x: 400, y: 300 });
  pointer("pointermove", 280, 300);
  pointer("pointermove", 540, 340, { pointerId: 2, isPrimary: false });
  near(under({ x: 410, y: 320 }), held);
  expect(camera.get().scale).toBeCloseTo(Math.hypot(260, 40) / 200, 6);
});

it("does not jump when one finger lifts, and the other goes on moving the map", () => {
  pointer("pointerdown", 300, 300);
  pointer("pointerdown", 500, 300, { pointerId: 2, isPrimary: false });
  pointer("pointermove", 560, 300, { pointerId: 2, isPrimary: false });
  const pinched = camera.get();
  pointer("pointerup", 300, 300);
  pointer("pointermove", 560, 300, { pointerId: 2, isPrimary: false });
  expect(camera.get()).toEqual(pinched);
  pointer("pointermove", 570, 305, { pointerId: 2, isPrimary: false });
  expect(camera.get()).toEqual({ ...pinched, x: pinched.x + 10, y: pinched.y + 5 });
});

it("keeps two fingers on one spot and the zoom limit from breaking the view", () => {
  pointer("pointerdown", 300, 300);
  pointer("pointerdown", 300, 300, { pointerId: 2, isPrimary: false });
  pointer("pointermove", 900, 300, { pointerId: 2, isPrimary: false });
  expect(camera.get().scale).toBe(MAX_SCALE);
  pointer("pointermove", 300, 300, { pointerId: 2, isPrimary: false });
  expect(Object.values(camera.get()).every(Number.isFinite)).toBe(true);
});

it("a click on the background is one, and the click that ends a drag is not", () => {
  pointer("pointerdown", 400, 300);
  pointer("pointermove", 402, 301);
  pointer("pointerup", 402, 301);
  click(canvas());
  expect(background).toHaveBeenCalledTimes(1);
  expect(camera.get()).toEqual({ x: 0, y: 0, scale: 1 });

  pointer("pointerdown", 400, 300);
  pointer("pointermove", 460, 300);
  pointer("pointerup", 460, 300);
  click(canvas());
  expect(background).toHaveBeenCalledTimes(1);
  click(canvas());
  expect(background).toHaveBeenCalledTimes(2);
});

it("a node takes its own click, unless the map was dragged by it", () => {
  const node = document.getElementById("payables")!;
  pointer("pointerdown", 80, 40, { on: node });
  pointer("pointerup", 80, 40, { on: node });
  click(node);
  expect(clicked).toHaveBeenCalledTimes(1);
  expect(background).not.toHaveBeenCalled();

  pointer("pointerdown", 80, 40, { on: node });
  pointer("pointermove", 120, 40, { on: node });
  pointer("pointerup", 120, 40);
  expect(camera.get().x).toBe(40);
  click(node);
  expect(clicked).toHaveBeenCalledTimes(1);
});

it("the keyboard still presses a node after a drag that ended with no click", () => {
  pointer("pointerdown", 400, 300);
  pointer("pointermove", 460, 300);
  pointer("pointerup", 460, 300);
  click(document.getElementById("payables")!, 0);
  expect(clicked).toHaveBeenCalledTimes(1);
});

it("lets go when the button was released elsewhere, the system cancels, or the capture is lost", () => {
  const moves = () => { const before = camera.get().x; pointer("pointermove", 700, 300); return camera.get().x !== before; };
  const drag = () => { pointer("pointerdown", 400, 300); pointer("pointermove", 460, 300); };
  drag();
  pointer("pointermove", 600, 300, { buttons: 0 });
  expect(moves()).toBe(false);
  drag();
  pointer("pointercancel", 460, 300);
  expect(moves()).toBe(false);
  drag();
  pointer("lostpointercapture", 460, 300);
  expect(moves()).toBe(false);
});

it("goes on when the finger's capture passes from a node to the canvas", () => {
  const node = document.getElementById("payables")!;
  pointer("pointerdown", 80, 40, { on: node });
  pointer("pointermove", 100, 40, { on: node });
  pointer("lostpointercapture", 100, 40, { on: node });
  pointer("pointermove", 130, 40);
  expect(camera.get().x).toBe(50);
});

it("leaves the other mouse buttons alone", () => {
  pointer("pointerdown", 400, 300, { button: 2, buttons: 2 });
  pointer("pointermove", 500, 300, { buttons: 2 });
  expect(camera.get().x).toBe(0);
});

it("takes the trackpad pinch of Safari, and not twice when fingers are on the screen", () => {
  const gesture = (type: string, scale: number) => {
    const event = Object.assign(new Event(type, { bubbles: true, cancelable: true }), { scale, clientX: 300, clientY: 200 });
    canvas().dispatchEvent(event);
    return event;
  };
  const before = under({ x: 300, y: 200 });
  expect(gesture("gesturestart", 1).defaultPrevented).toBe(true);
  gesture("gesturechange", 1.1);
  gesture("gesturechange", 1.21);
  expect(camera.get().scale).toBeCloseTo(1.21, 6);
  near(under({ x: 300, y: 200 }), before);
  pointer("pointerdown", 300, 300);
  gesture("gesturestart", 1);
  gesture("gesturechange", 1.2);
  expect(camera.get().scale).toBeCloseTo(1.21, 6);
});

it("keeps the middle when the canvas changes size, and the view while it is hidden", () => {
  const resize = (width: number, height: number) => { size = { width, height }; flushSync(() => { for (const callback of observers) callback(); }); };
  resize(560, 600);
  expect(camera.get()).toEqual({ x: -220, y: 0, scale: 1 });
  resize(0, 0);
  expect(camera.get()).toEqual({ x: -220, y: 0, scale: 1 });
  resize(1000, 600);
  expect(camera.get()).toEqual({ x: 0, y: 0, scale: 1 });
});

it("stops listening when it leaves", () => {
  flushSync(() => root.render(null));
  expect(observers.size).toBe(0);
  expect(() => camera.set({ x: 9, y: 9, scale: 1 })).not.toThrow();
});
