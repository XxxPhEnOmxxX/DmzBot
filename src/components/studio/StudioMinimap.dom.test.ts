// @vitest-environment happy-dom
import { createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { flushSync } from "react-dom";
import { afterEach, beforeEach, expect, it } from "vitest";
import { renderMark, renderedSince } from "@/testing/render-counts";
import { createCamera, type Camera } from "@/lib/studio/camera";
import { sizeAt } from "@/lib/studio/detail";
import { studioFixture } from "@/lib/studio/fixtures";
import { layoutTree } from "@/lib/studio/layout";
import { buildTree } from "@/lib/studio/tree";
import { StudioMinimap } from "./StudioMinimap";

const tree = buildTree(studioFixture(300)), layout = layoutTree(tree, new Set(tree.nodes.keys()), sizeAt(2));
let container: HTMLDivElement, root: Root, camera: Camera;
const map = () => container.querySelector<HTMLElement>("[data-studio-minimap]");
const frame = () => ["x", "y", "width", "height"].map((name) => Number(map()!.querySelector("rect")!.getAttribute(name)));
beforeEach(() => {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  camera = createCamera({ x: 500, y: 300, scale: 1 });
  camera.resize({ width: 1000, height: 600 });
  flushSync(() => root.render(createElement(StudioMinimap, { camera, tree, layout })));
});
afterEach(() => { flushSync(() => root.unmount()); container.remove(); });

it("shows only while the tree is larger than the screen", () => {
  expect(map()).not.toBeNull();
  const { width, height } = layout.bounds;
  flushSync(() => camera.resize({ width: width + 10, height: height + 10 }));
  expect(map()).toBeNull();
  flushSync(() => camera.zoomAt({ x: 0, y: 0 }, 1.5));
  expect(map()).not.toBeNull();
});

it("is out of the way of Tab, of screen readers and of phones", () => {
  expect(map()!.getAttribute("aria-hidden")).toBe("true");
  expect([...map()!.querySelectorAll<HTMLElement>("*"), map()!].some((found) => found.tabIndex >= 0)).toBe(false);
  expect(map()!.className).toContain("max-md:hidden");
});

it("follows the camera without drawing anything again", () => {
  const before = frame(), mark = renderMark();
  camera.set({ x: 100, y: 300, scale: 1 });
  expect(frame()[0]).toBeGreaterThan(before[0]!);
  camera.set({ x: 100, y: 300, scale: 0.8 });
  expect(frame()[2]).toBeGreaterThan(before[2]!);
  expect(renderedSince(mark)).toEqual([]);
});

it("takes the map where it is pressed and dragged", () => {
  const picture = map()!.querySelector("svg")!;
  picture.getBoundingClientRect = () => new DOMRect(0, 0, 176, 112);
  const point = (type: string, x: number, y: number) => flushSync(() => { picture.dispatchEvent(new PointerEvent(type, { clientX: x, clientY: y, button: 0, buttons: 1, pointerId: 1, bubbles: true })); });
  const middle = () => { const [x, y, width, height] = frame(); return [x! + width! / 2, y! + height! / 2]; };
  point("pointerdown", 60, 40);
  expect(middle()[0]).toBeCloseTo(60, 0);
  expect(middle()[1]).toBeCloseTo(40, 0);
  point("pointermove", 90, 70);
  expect(middle()[0]).toBeCloseTo(90, 0);
  expect(camera.get().scale).toBe(1);
  const press = new MouseEvent("mousedown", { bubbles: true, cancelable: true });
  picture.dispatchEvent(press);
  expect(press.defaultPrevented, "the focus stays in the tree").toBe(true);
});
