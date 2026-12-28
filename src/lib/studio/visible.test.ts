import { describe, expect, it } from "vitest";
import type { Box } from "./camera";
import { aroundScreen, MARGIN, MAX_DRAWN, visibleKeys } from "./visible";

const SCREEN = { width: 1000, height: 600 };
const layout = (boxes: Record<string, Partial<Box>>) => ({ boxes: new Map(Object.entries(boxes).map(([key, box]) => [key, { x: 0, y: 0, width: 100, height: 40, ...box }])) });
const home = { x: 0, y: 0, scale: 1 };

describe("visibleKeys", () => {
  it("keeps one it is told to, however far, in its place and within the ceiling", () => {
    const boxes: Record<string, Partial<Box>> = { far: { x: 90_000 } };
    for (let i = 0; i < 300; i++) boxes[`screen-${i}`] = { x: (i % 20) * 45, y: Math.floor(i / 20) * 35, width: 10, height: 10 };
    expect(visibleKeys(layout(boxes), home, SCREEN)).not.toContain("far");
    const keys = visibleKeys(layout(boxes), home, SCREEN, "far");
    expect(keys[0]).toBe("far");
    expect(keys).toHaveLength(MAX_DRAWN);
    expect(visibleKeys(layout({ on: {} }), home, SCREEN, "gone")).toEqual(["on"]);
  });

  it("draws what is on screen and one small screen around it", () => {
    const tree = layout({ on: {}, beside: { x: 1000 + MARGIN - 1 }, past: { x: 1000 + MARGIN + 1 }, before: { x: -100 - MARGIN + 1 }, far: { x: -100 - MARGIN - 1 }, below: { y: 600 + MARGIN + 1 } });
    expect(visibleKeys(tree, home, SCREEN)).toEqual(["on", "beside", "before"]);
  });

  it("follows the view, with the margin measured on the screen at any zoom", () => {
    const tree = layout({ a: {}, b: { x: 3000 } });
    expect(visibleKeys(tree, home, SCREEN)).toEqual(["a"]);
    expect(visibleKeys(tree, { x: -2900, y: 0, scale: 1 }, SCREEN)).toEqual(["b"]);
    expect(visibleKeys(tree, { x: 0, y: 0, scale: 0.4 }, SCREEN)).toEqual(["a", "b"]);
    const edge = layout({ edge: { x: (1000 + MARGIN - 1) / 0.5 } });
    expect(visibleKeys(edge, { x: 0, y: 0, scale: 0.5 }, SCREEN)).toEqual(["edge"]);
  });

  it("never draws more than the ceiling, and drops the margin before the screen", () => {
    const boxes: Record<string, Partial<Box>> = {};
    for (let i = 0; i < 150; i++) boxes[`margin-${i}`] = { x: 1010 + i, width: 10, height: 10, y: 300 };
    for (let i = 0; i < 150; i++) boxes[`screen-${i}`] = { x: (i % 15) * 60, y: Math.floor(i / 15) * 55, width: 10, height: 10 };
    const keys = visibleKeys(layout(boxes), home, SCREEN);
    expect(keys).toHaveLength(MAX_DRAWN);
    expect(keys.filter((key) => key.startsWith("screen-"))).toHaveLength(150);
    expect(keys).toContain("margin-0");
    expect(keys).not.toContain("margin-149");
  });

  it("keeps the order of the tree when it has to leave some out", () => {
    const boxes: Record<string, Partial<Box>> = {};
    for (let i = 0; i < 1200; i++) boxes[`bot-${String(i).padStart(4, "0")}`] = { x: ((i * 7) % 40) * 20, y: ((i * 13) % 30) * 15, width: 10, height: 10 };
    const keys = visibleKeys(layout(boxes), home, SCREEN);
    expect(keys).toHaveLength(MAX_DRAWN);
    expect(keys).toEqual([...keys].sort());
    expect(visibleKeys(layout(boxes), home, SCREEN)).toEqual(keys);
  });

  it("draws nothing on a screen with no size", () => {
    expect(visibleKeys(layout({ a: {} }), home, { width: 0, height: 0 })).toEqual([]);
  });
});

describe("aroundScreen", () => {
  const past = ({ x, y, width, height }: Box, view: { x: number; y: number; scale: number }) =>
    [-(x * view.scale + view.x), -(y * view.scale + view.y), (x + width) * view.scale + view.x - SCREEN.width, (y + height) * view.scale + view.y - SCREEN.height];

  it("keeps the margin past every edge while the map moves and zooms, and never much more", () => {
    let last: Box | null = null, changes = 0;
    for (let at = 0; at < 4000; at++) {
      const view = { x: Math.sin(at / 90) * 5000, y: Math.cos(at / 70) * 9000, scale: 0.98 + Math.sin(at / 50) * 0.72 };
      const next: Box = aroundScreen(view, SCREEN, last)!;
      if (next !== last) changes++;
      last = next;
      const sides = past(next, view);
      expect(Math.min(...sides)).toBeGreaterThanOrEqual(MARGIN - 0.01);
      expect(Math.max(...sides)).toBeLessThanOrEqual(MARGIN * 4 + 0.01);
    }
    expect(changes).toBeLessThan(2000);
  });

  it("is the same one while the map moves a little, any way, so that nothing is drawn again", () => {
    const first = aroundScreen({ x: 0, y: 0, scale: 1 }, SCREEN)!;
    for (const [x, y, scale] of [[MARGIN - 1, 0, 1], [0, 1 - MARGIN, 1], [-20, 15, 1.1], [10, 10, 0.9]] as const) expect(aroundScreen({ x, y, scale }, SCREEN, first)).toBe(first);
    expect(aroundScreen({ x: MARGIN + 1, y: 0, scale: 1 }, SCREEN, first)).not.toBe(first);
  });

  it("is nothing on a screen with no size", () => {
    expect(aroundScreen(home, { width: 0, height: 0 })).toBeNull();
  });
});
