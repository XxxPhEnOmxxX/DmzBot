// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createCamera, MAX_SCALE, MIN_SCALE, MOVE_MS, type Camera, type Point } from "./camera";

const SCREEN = { width: 1000, height: 600 };
/** What the map has under a point of the screen. */
const under = (camera: Camera, point: Point) => {
  const { x, y, scale } = camera.get();
  return { x: (point.x - x) / scale, y: (point.y - y) / scale };
};
function near(actual: object, expected: Record<string, number>) {
  for (const [key, value] of Object.entries(expected)) expect((actual as Record<string, number>)[key], key).toBeCloseTo(value, 6);
}
function measured(view = { x: 0, y: 0, scale: 1 }) {
  const camera = createCamera(view);
  camera.resize(SCREEN);
  return camera;
}

beforeEach(() => { vi.useFakeTimers({ toFake: ["requestAnimationFrame", "cancelAnimationFrame", "performance"] }); });
afterEach(() => {
  vi.useRealTimers();
  delete document.documentElement.dataset.reducedMotion;
});

describe("zoom", () => {
  it("keeps what is under the point where it was", () => {
    const camera = measured({ x: 130, y: -40, scale: 0.8 });
    const point = { x: 310, y: 222 };
    const before = under(camera, point);
    camera.zoomAt(point, 1.4);
    expect(camera.get().scale).toBeCloseTo(1.12, 6);
    near(under(camera, point), before);
  });

  it("stops at the limits without drifting", () => {
    const camera = measured();
    camera.zoomAt({ x: 100, y: 100 }, 50);
    expect(camera.get().scale).toBe(MAX_SCALE);
    const atMost = camera.get();
    camera.zoomAt({ x: 900, y: 10 }, 2);
    expect(camera.get()).toEqual(atMost);
    camera.zoomAt({ x: 100, y: 100 }, 0.001);
    expect(camera.get().scale).toBe(MIN_SCALE);
  });

  it("says where the last zoom held still, and the middle otherwise", () => {
    const camera = measured();
    expect(camera.pivot()).toEqual({ x: 500, y: 300 });
    camera.zoomAt({ x: 12, y: 34 }, 1.1);
    expect(camera.pivot()).toEqual({ x: 12, y: 34 });
    camera.set({ x: 5, y: 5, scale: 1 });
    expect(camera.pivot()).toEqual({ x: 500, y: 300 });
  });
});

describe("fit", () => {
  it("brings the whole box to the middle", () => {
    const camera = measured();
    camera.fit({ x: -1000, y: -200, width: 2000, height: 400 });
    const { scale } = camera.get();
    expect(2000 * scale).toBeLessThanOrEqual(SCREEN.width);
    near(under(camera, { x: 500, y: 300 }), { x: 0, y: 0 });
  });

  it("never goes past the limits: a huge tree is centred, a small one is not blown up", () => {
    const camera = measured();
    camera.fit({ x: 0, y: 0, width: 90_000, height: 90_000 });
    expect(camera.get().scale).toBe(MIN_SCALE);
    near(under(camera, { x: 500, y: 300 }), { x: 45_000, y: 45_000 });
    camera.fit({ x: 0, y: 0, width: 10, height: 10 });
    expect(camera.get().scale).toBe(1);
    camera.fit({ x: 0, y: 0, width: 0, height: 0 });
    expect(camera.get().scale).toBe(1);
  });

  it("waits for the screen to be measured, unless a view is set meanwhile", () => {
    const waiting = createCamera({ x: 0, y: 0, scale: 1 });
    waiting.fit({ x: 0, y: 0, width: 2000, height: 100 });
    expect(waiting.get()).toEqual({ x: 0, y: 0, scale: 1 });
    waiting.resize(SCREEN);
    near(under(waiting, { x: 500, y: 300 }), { x: 1000, y: 50 });

    const moved = createCamera({ x: 0, y: 0, scale: 1 });
    moved.fit({ x: 0, y: 0, width: 2000, height: 100 });
    moved.set({ x: 7, y: 8, scale: 0.5 });
    moved.resize(SCREEN);
    expect(moved.get()).toEqual({ x: 7, y: 8, scale: 0.5 });
  });
});

describe("resize", () => {
  it("keeps the middle in the middle, and gives the same view back when the room returns", () => {
    const camera = measured({ x: 20, y: 30, scale: 0.7 });
    const before = camera.get();
    const middle = under(camera, { x: 500, y: 300 });
    camera.resize({ width: 560, height: 600 });
    near(under(camera, { x: 280, y: 300 }), middle);
    camera.resize(SCREEN);
    near(camera.get(), { ...before });
  });

  it("ignores a canvas that is hidden", () => {
    const camera = measured({ x: 20, y: 30, scale: 0.7 });
    camera.resize({ width: 0, height: 0 });
    expect(camera.size()).toEqual(SCREEN);
    camera.resize(SCREEN);
    expect(camera.get()).toEqual({ x: 20, y: 30, scale: 0.7 });
  });
});

describe("animation", () => {
  it("gets there within 260 ms, passing through the middle", () => {
    const camera = measured();
    expect(MOVE_MS).toBeLessThanOrEqual(260);
    camera.set({ x: 400, y: 0, scale: 0.5 }, { animate: true });
    expect(camera.get().x).toBe(0);
    vi.advanceTimersByTime(48);
    expect(camera.get().x).toBeGreaterThan(0);
    expect(camera.get().x).toBeLessThan(400);
    vi.advanceTimersByTime(260);
    expect(camera.get()).toEqual({ x: 400, y: 0, scale: 0.5 });
  });

  it("holds the point still on every frame of a zoom, and adds up quick presses", () => {
    const camera = measured();
    const point = { x: 200, y: 100 };
    camera.zoomAt(point, 0.8, { animate: true });
    vi.advanceTimersByTime(32);
    near(under(camera, point), point);
    camera.zoomAt(point, 0.8, { animate: true });
    vi.advanceTimersByTime(400);
    expect(camera.get().scale).toBeCloseTo(0.64, 6);
    near(under(camera, point), point);
  });

  it("gives way to a hand on the map", () => {
    const camera = measured();
    camera.set({ x: 400, y: 0, scale: 1 }, { animate: true });
    vi.advanceTimersByTime(32);
    camera.set({ x: 10, y: 10, scale: 1 });
    vi.advanceTimersByTime(400);
    expect(camera.get()).toEqual({ x: 10, y: 10, scale: 1 });
  });

  it("carries a shift or a resize along instead of losing it", () => {
    const camera = measured();
    camera.set({ x: 400, y: 0, scale: 1 }, { animate: true });
    vi.advanceTimersByTime(32);
    camera.shift({ x: 5, y: 7 });
    camera.resize({ width: 800, height: 600 });
    vi.advanceTimersByTime(400);
    expect(camera.get()).toEqual({ x: 305, y: 7, scale: 1 });
  });

  it.each(["app setting", "system setting"])("jumps with reduced motion: %s", (where) => {
    if (where === "app setting") document.documentElement.dataset.reducedMotion = "true";
    else vi.spyOn(window, "matchMedia").mockReturnValue({ matches: true } as MediaQueryList);
    const camera = measured();
    const seen = vi.fn();
    camera.subscribe(seen);
    camera.set({ x: 400, y: 0, scale: 0.5 }, { animate: true });
    expect(camera.get()).toEqual({ x: 400, y: 0, scale: 0.5 });
    vi.advanceTimersByTime(400);
    expect(seen).toHaveBeenCalledTimes(1);
    vi.restoreAllMocks();
  });
});

it("tells listeners only about a change, until they leave", () => {
  const camera = measured();
  const seen = vi.fn();
  const leave = camera.subscribe(seen);
  camera.set({ x: 0, y: 0, scale: 1 });
  expect(seen).not.toHaveBeenCalled();
  camera.set({ x: 1, y: 0, scale: 1 });
  expect(seen).toHaveBeenCalledTimes(1);
  leave();
  camera.set({ x: 2, y: 0, scale: 1 });
  expect(seen).toHaveBeenCalledTimes(1);
});

it("does not take a view that is not a number", () => {
  const camera = createCamera({ x: Number.NaN, y: 0, scale: 9 });
  expect(camera.get()).toEqual({ x: 0, y: 0, scale: 1 });
  camera.set({ x: 1, y: Infinity, scale: 1 });
  expect(camera.get()).toEqual({ x: 0, y: 0, scale: 1 });
  camera.set({ x: 1, y: 1, scale: 9 });
  expect(camera.get().scale).toBe(MAX_SCALE);
});
