import { describe, expect, it } from "vitest";
import { placeNotes } from "./notes";

const line = { x1: 0, y1: 0, c1: 100, c2: 200, x2: 300, y2: 0 };
const over = (a: { x: number; y: number }, b: { x: number; y: number }, width: number, height: number) => Math.abs(a.x - b.x) < width && Math.abs(a.y - b.y) < height;

describe("where a line's note goes", () => {
  it("is the middle, when nothing is there", () => {
    expect(placeNotes([{ line, width: 40, height: 20 }], [])).toEqual([{ x: 150, y: 0 }]);
  });
  it("is another point of the line when a node covers the middle", () => {
    const [at] = placeNotes([{ line, width: 40, height: 20 }], [{ x: 120, y: -20, width: 60, height: 40 }]);
    expect(at!.x + 20 <= 120 || at!.x - 20 >= 180).toBe(true);
    expect(at!.y).toBe(0);
  });
  it("is not over another note", () => {
    const [a, b] = placeNotes([{ line, width: 40, height: 20 }, { line, width: 40, height: 20 }], []);
    expect(over(a!, b!, 40, 20)).toBe(false);
  });
  it("is over another note rather than over a node, when the line has no more room", () => {
    const notes = Array.from({ length: 12 }, () => ({ line, width: 40, height: 20 })), nodes = [{ x: 120, y: -20, width: 60, height: 40 }];
    for (const at of placeNotes(notes, nodes)) expect(at!.x + 20 <= 120 || at!.x - 20 >= 180 || Math.abs(at!.y) >= 30).toBe(true);
  });
  it("is right beside the node that covers the whole line", () => {
    const [at] = placeNotes([{ line, width: 40, height: 20 }], [{ x: -50, y: -30, width: 400, height: 60 }]);
    expect(at!.x).toBe(150);
    expect(Math.abs(at!.y)).toBeGreaterThanOrEqual(40);
    expect(Math.abs(at!.y)).toBeLessThan(60);
  });
  it("is on the side a line goes round by, when nodes leave no room on it", () => {
    const round = { x1: 0, y1: 0, c1: -40, c2: -40, x2: 0, y2: 120 };
    const [at] = placeNotes([{ line: round, width: 100, height: 20 }], [{ x: 0, y: -80, width: 200, height: 110 }, { x: 0, y: 40, width: 200, height: 160 }]);
    expect(at!.y).toBe(60);
    expect(at!.x + 50).toBeLessThan(0);
  });
  it("is nowhere when nodes cover the line and all around it", () => {
    expect(placeNotes([{ line, width: 40, height: 20 }], [{ x: -500, y: -500, width: 2000, height: 1000 }])).toEqual([null]);
  });
});
