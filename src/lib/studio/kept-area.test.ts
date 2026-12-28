// @vitest-environment happy-dom
import { beforeEach, expect, it, vi } from "vitest";
import { createCamera } from "./camera";
import { areaOf, loadArea, saveArea, showsAny, viewOf } from "./kept-area";

const ana = { environment: "e1", person: "ana" };
beforeEach(() => localStorage.clear());

it("keeps the middle and the zoom, for each person and environment", () => {
  saveArea(ana, { x: 10, y: -4, scale: 0.8 });
  expect(loadArea(ana)).toEqual({ x: 10, y: -4, scale: 0.8 });
  expect(loadArea({ ...ana, person: "rui" })).toBeNull();
  expect(loadArea({ ...ana, environment: "e2" })).toBeNull();
});

it.each(["{", "null", "[]", '{"x":1,"y":2}', '{"x":1,"y":2,"scale":0}', '{"x":"1","y":2,"scale":1}'])("ignores %s", (kept) => {
  saveArea(ana, { x: 0, y: 0, scale: 1 });
  localStorage.setItem(localStorage.key(0)!, kept);
  expect(loadArea(ana)).toBeNull();
});

it("shows the same middle in a window of another size", () => {
  const camera = createCamera({ x: 0, y: 0, scale: 1 });
  expect(areaOf(camera), "not measured yet").toBeNull();
  camera.resize({ width: 1000, height: 600 });
  camera.set({ x: 100, y: 50, scale: 0.5 });
  const area = areaOf(camera)!;
  camera.resize({ width: 480, height: 900 });
  camera.set(viewOf(area, { width: 480, height: 900 }));
  expect(areaOf(camera)).toEqual(area);
});

it("knows when nothing of the map is left in the area", () => {
  const box = { x: 0, y: 0, width: 100, height: 50 }, size = { width: 400, height: 300 };
  expect(showsAny([box], { x: 0, y: 0, scale: 1 }, size)).toBe(true);
  expect(showsAny([box], { x: 299, y: 0, scale: 1 }, size)).toBe(true);
  expect(showsAny([box], { x: 301, y: 0, scale: 1 }, size)).toBe(false);
  expect(showsAny([box], { x: 301, y: 0, scale: 0.5 }, size)).toBe(true);
  expect(showsAny([], { x: 0, y: 0, scale: 1 }, size)).toBe(false);
});

it("goes on without storage", () => {
  vi.stubGlobal("localStorage", { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("blocked"); } });
  saveArea(ana, { x: 0, y: 0, scale: 1 });
  expect(loadArea(ana)).toBeNull();
  vi.unstubAllGlobals();
});
