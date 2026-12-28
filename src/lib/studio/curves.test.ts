import { describe, expect, it } from "vitest";
import type { StudioView } from "../../../shared/studio";
import { curveBetween } from "./curves";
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
