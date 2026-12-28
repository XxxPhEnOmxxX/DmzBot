import { describe, expect, it } from "vitest";
import type { StudioView } from "../../../shared/studio";
import { curveBetween, strokeNear } from "./curves";
import { enlargement, sizeAt, treeAt, type Detail } from "./detail";
import { layoutTree, type Box } from "./layout";
import type { Curve } from "./notes";
import { buildTree } from "./tree";

const BOTS = ["bot:a", "bot:b", "bot:c", "bot:d"];
const viewOn = (side: "left" | "right"): StudioView => ({
  version: "1", root: "company", unavailable: [], links: [],
  nodes: ["company", "unit:u", "unit:v", ...BOTS].map((id) => ({ id, kind: id.split(":")[0]!, name: id, can: [] })),
  places: [{ node: "unit:u", parent: "company", side }, { node: "unit:v", parent: "company", side: side === "left" ? "right" : "left" }, ...BOTS.map((node) => ({ node, parent: "unit:u" }))],
  items: BOTS.map((holder) => ({ id: `i:${holder}`, holder, family: "skill", name: "Extrato", meaning: "assigned", origin: { kind: "own" }, can: [] })),
}) as StudioView;

/** Where StudioNodeFrame puts the menu's button, as circles, in the sizes written there. `end` is the right side unless the page reads the other way. */
const more = (box: Box, detail: Detail, rtl: boolean) => {
  const larger = enlargement(detail), inset = (detail < 3 ? 4 : 24) * larger;
  return { x: rtl ? box.x + inset : box.x + box.width - inset, y: box.y + (detail < 3 ? -2 : 0) * larger, r: 12 * larger };
};
const opener = (box: Box, detail: Detail, left: boolean) => ({ x: left ? box.x : box.x + box.width, y: box.y + box.height / 2, r: 12 * enlargement(detail) });
const points = ({ x1, y1, c1, c2, x2, y2 }: Curve) => Array.from({ length: 201 }, (_, at) => {
  const t = at / 200, u = 1 - t;
  return { x: u ** 3 * x1 + 3 * u * u * t * c1 + 3 * u * t * t * c2 + t ** 3 * x2, y: (u ** 3 + 3 * u * u * t) * y1 + (3 * u * t * t + t ** 3) * y2 };
});

describe("a line that goes round by the outside", () => {
  for (const detail of [2, 3, 4] as const) for (const side of ["left", "right"] as const) for (const rtl of [false, true]) for (const what of ["link", "work"] as const) for (const branches of [false, true]) {
    it(`keeps clear of every button: ${what}, level ${detail}, ${side}${rtl ? ", right to left" : ""}${branches ? ", with branches" : ""}`, () => {
      const whole = buildTree(viewOn(side)), tree = treeAt(whole, { detail, look: branches ? "structure" : "activity", advanced: true }), larger = enlargement(detail);
      const { boxes } = layoutTree(tree, new Set(["company", "company/unit:u"]), sizeAt(detail)), key = (id: string) => `company/unit:u/${id}`;
      for (const [from, to] of [["bot:a", "bot:b"], ["bot:b", "bot:a"], ["bot:a", "bot:d"], ["bot:d", "bot:b"]] as const) {
        const { line } = curveBetween(whole, tree, key(from), key(to), boxes, detail, what);
        const circles = BOTS.flatMap((id) => [more(boxes.get(key(id))!, detail, rtl), ...(tree.nodes.get(key(id))!.children.length ? [opener(boxes.get(key(id))!, detail, side === "left")] : [])]);
        const nearest = Math.min(...points(line).flatMap(({ x, y }) => circles.map((one) => (Math.hypot(x - one.x, y - one.y) - one.r) / larger)));
        // Half a bead, as written, and a little.
        expect(nearest, `${from} to ${to}`).toBeGreaterThanOrEqual(what === "work" ? 2.8 : 1.5);
      }
    });
  }

  it("goes as far out on the screen at every level", () => {
    const whole = buildTree(viewOn("right"));
    const out = ([2, 3, 4] as const).map((detail) => {
      const tree = treeAt(whole, { detail, look: "activity", advanced: true }), { boxes } = layoutTree(tree, new Set(["company", "company/unit:u"]), sizeAt(detail));
      const { line } = curveBetween(whole, tree, "company/unit:u/bot:a", "company/unit:u/bot:b", boxes, detail, "work");
      return (Math.max(...points(line).map(({ x }) => x)) - boxes.get("company/unit:u/bot:a")!.x - boxes.get("company/unit:u/bot:a")!.width) / enlargement(detail);
    });
    for (const one of out) expect(one).toBeGreaterThan(14);
  });
});

describe("strokeNear", () => {
  const seen = { x: 0, y: 0, width: 1000, height: 600 };
  const branch = (x1: number, y1: number, x2: number, y2: number): Curve => ({ x1, y1, x2, y2, c1: (x1 + x2) / 2, c2: (x1 + x2) / 2 });
  const branchNear = (...ends: Parameters<typeof branch>) => strokeNear(branch(...ends), seen)?.d ?? null;
  /** Every point of a stroke, from its own writing. */
  const points = (d: string, pieces = 100) => {
    const [x1, y1, c1, d1, c2, d2, x2, y2] = d.match(/-?[\d.]+(?:e-?\d+)?/g)!.map(Number) as [number, number, number, number, number, number, number, number];
    return Array.from({ length: pieces + 1 }, (_, at) => { const t = at / pieces, u = 1 - t, mix = (a: number, b: number, c: number, e: number) => a * u ** 3 + 3 * b * t * u ** 2 + 3 * c * t ** 2 * u + e * t ** 3; return { x: mix(x1, c1, c2, x2), y: mix(y1, d1, d2, y2) }; });
  };

  it("draws one that is all near as it is", () => {
    expect(branchNear(100, 100, 300, 500)).toBe("M100 100C200 100 200 500 300 500");
    expect(branchNear(300, 200, 100, 200)).toBe("M300 200C200 200 200 200 100 200");
  });

  it("draws one that only crosses the screen, both its ends far away, and no more of it than what is near", () => {
    for (const [x1, y1, x2, y2] of [[200, -30_000, 700, 40_000], [700, 40_000, 200, -30_000], [900, -5000, 100, 700], [100, 50, 400, 9000]] as const) {
      const whole = points(`M${x1} ${y1}C${(x1 + x2) / 2} ${y1} ${(x1 + x2) / 2} ${y2} ${x2} ${y2}`), near = points(branchNear(x1, y1, x2, y2)!);
      const tops = near.map(({ y }) => y);
      expect(Math.min(...tops)).toBeCloseTo(Math.max(0, Math.min(y1, y2)), 4);
      expect(Math.max(...tops)).toBeCloseTo(Math.min(600, Math.max(y1, y2)), 4);
      // The same way: each of its points is on the whole curve, by the height it is at.
      for (const { x, y } of near) {
        const at = whole.findIndex((point, index) => index > 0 && (point.y - y) * (whole[index - 1]!.y - y) <= 0), a = whole[at - 1]!, b = whole[at]!;
        expect(x).toBeGreaterThanOrEqual(Math.min(a.x, b.x) - 0.01);
        expect(x).toBeLessThanOrEqual(Math.max(a.x, b.x) + 0.01);
      }
    }
  });

  it("draws none that does not come near, though its two ends are on opposite corners", () => {
    expect(branchNear(100, -900, 300, -100)).toBeNull();
    expect(branchNear(1200, 100, 1400, 500)).toBeNull();
    expect(branchNear(-3000, 590, 100, -20_000)).toBeNull();
  });

  it("says how much of the way it left out before it, for the dashes to stay where they were", () => {
    const long = (line: Curve, far: number) => {
      let sum = 0, last: { x: number; y: number } | undefined;
      for (const point of points(`M${line.x1} ${line.y1}C${line.c1} ${line.y1} ${line.c2} ${line.y2} ${line.x2} ${line.y2}`, 20_000)) {
        if (last) { if ((point.y - far) * Math.sign(line.y2 - line.y1) > 0) return sum; sum += Math.hypot(point.x - last.x, point.y - last.y); }
        last = point;
      }
      return sum;
    };
    // Round by the outside, as between two nodes of one side, down and up.
    for (const line of [{ x1: 400, y1: -9000, x2: 420, y2: 7000, c1: 900, c2: 900 }, { x1: 400, y1: 12_000, x2: 420, y2: -800, c1: -300, c2: 1500 }]) {
      const { d, before } = strokeNear(line, seen)!;
      expect(Math.abs(before - long(line, Number(/^M\S+ (\S+?)C/.exec(d)![1])))).toBeLessThan(1);
    }
    expect(strokeNear({ x1: 100, y1: 100, x2: 300, y2: 9000, c1: 600, c2: 600 }, seen)!.before).toBe(0);
  });

  it("finds a curve that comes near only by its middle", () => {
    expect(strokeNear({ x1: 1300, y1: 100, x2: 1300, y2: 500, c1: 700, c2: 700 }, seen)).not.toBeNull();
    expect(strokeNear({ x1: 1300, y1: 100, x2: 1300, y2: 500, c1: 1900, c2: 1900 }, seen)).toBeNull();
  });
});
