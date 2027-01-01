// Where the note of each line goes (2026-12-27-86).
import type { Box } from "./layout";
import { touches } from "./areas";

/** A line between two points that leaves and arrives level: a cubic whose control points keep the height of its ends. */
export interface Curve { x1: number; y1: number; c1: number; c2: number; x2: number; y2: number }

// The middle first, then further and further from it.
const PLACES = [0.5, 0.4, 0.6, 0.3, 0.7, 0.2, 0.8, 0.12, 0.88];
// Off the line, in heights of the note: above and below, nearest first.
const ASIDE = Array.from({ length: 16 }, (_, at) => (Math.floor(at / 2) + 1) * 0.5 * (at % 2 ? 1 : -1));

function pointAt({ x1, y1, c1, c2, x2, y2 }: Curve, t: number): { x: number; y: number } {
  const u = 1 - t, a = u ** 3, b = 3 * u * u * t, c = 3 * u * t * t, d = t ** 3;
  return { x: a * x1 + b * c1 + c * c2 + d * x2, y: (a + b) * y1 + (c + d) * y2 };
}

/** Above and below the stretches of the line that show, the nearest first and, at each distance, from the arrow back. */
function besideShown(line: Curve, height: number, nodes: readonly Box[]): { x: number; y: number }[] {
  const shown = Array.from({ length: 41 }, (_, at) => pointAt(line, 1 - at / 40)).filter(({ x, y }) => !nodes.some((box) => touches(box, { x, y, width: 1, height: 1 })));
  return ASIDE.flatMap((step) => shown.map(({ x, y }) => ({ x, y: y + step * height })));
}

/** The middle of each note: on its line, clear of the nodes and, while there is room, of the notes before it. When nodes leave
 * no room on the line, to one side of its middle, or else just above or below what covers it; null when there is no room there either. */
export function placeNotes(notes: readonly { line: Curve; width: number; height: number; byEnds?: true }[], nodes: readonly Box[]): ({ x: number; y: number } | null)[] {
  const taken: Box[] = [];
  return notes.map(({ line, width, height, byEnds }) => {
    const boxAt = ({ x, y }: { x: number; y: number }): Box => ({ x: x - width / 2, y: y - height / 2, width, height });
    const middle = pointAt(line, 0.5), beside = [
      ...[-1, 1].map((side) => ({ x: middle.x + side * (width / 2 + height / 4), y: middle.y })),
      ...ASIDE.map((step) => ({ x: middle.x, y: middle.y + step * height })),
    ];
    const clear = (one: { x: number; y: number }) => !nodes.some((box) => touches(box, boxAt(one)));
    const free = [...PLACES.map((t) => pointAt(line, t)), ...(byEnds && !PLACES.some((t) => clear(pointAt(line, t))) ? besideShown(line, height, nodes) : []), ...beside].filter(clear);
    const point = free.find((one) => !taken.some((box) => touches(box, boxAt(one)))) ?? free[0] ?? null;
    if (point) taken.push(boxAt(point));
    return point;
  });
}
