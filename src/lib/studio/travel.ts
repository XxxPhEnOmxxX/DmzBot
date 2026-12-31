// Where the camera goes to show a place, or everything, given that the size of the nodes changes with the zoom
// (2026-12-27-86).
import { STUDIO_ROOT } from "../../../shared/studio";
import { centred, FIT_MARGIN, fitScale, type View } from "./camera";
import { openedAt, sizeAt, treeAt, type Detail, type Showing } from "./detail";
import { layoutTree, type Box, type Size, type StudioLayout } from "./layout";
import type { OpenedChoice } from "./opened";
import type { StudioTree } from "./tree";

/** Zooms that give each level coming from any other: a comfortable one, the least and the most. */
const SCALES: Record<Detail, { good: number; least: number; most: number }> = {
  1: { good: 0.4, least: 0, most: 0.46 }, 2: { good: 0.64, least: 0.54, most: 0.74 }, 3: { good: 1, least: 0.82, most: 1.12 }, 4: { good: 1.3, least: 1.2, most: 1.7 },
};
export const scaleFor = (detail: Detail): number => SCALES[detail].good;

/** How many times what the screen holds a tree may be, where bots are still drawn, and be shown cut instead of whole. */
const A_LITTLE_OVER = 2.25;
/** A canvas narrower than this is a phone's, where the view is the list. */
const NARROW = 480;

/** Where the origin falls along one side of a tree that does not fit: the company in the middle, with no empty room past
 * either end. */
function beside(company: number, start: number, end: number, room: number, scale: number): number {
  return Math.min(FIT_MARGIN - start * scale, Math.max(room - FIT_MARGIN - end * scale, room / 2 - company * scale));
}

/** A tree cut at `scale`, seen from the company's side: the ends are what stays out. */
function cut(bounds: Box, company: Box, size: Size, scale: number): View {
  const fits = (length: number, room: number) => length * scale <= room - FIT_MARGIN * 2;
  const middle = centred(bounds, size, scale), bottom = bounds.y + bounds.height, top = FIT_MARGIN - bounds.y * scale;
  const x = fits(bounds.width, size.width) ? middle.x : beside(company.x + company.width / 2, bounds.x, bounds.x + bounds.width, size.width, scale);
  // A tall one is cut below, unless that would take the company off the screen.
  const y = fits(bounds.height, size.height) ? middle.y
    : top + (company.y + company.height) * scale <= size.height - FIT_MARGIN ? top : beside(company.y + company.height / 2, bounds.y, bottom, size.height, scale);
  return { x, y, scale };
}

/** The level to see a place at: the one there is, unless it leaves the place out or says too little of it. */
export function detailFor(whole: StudioTree, key: string, showing: Showing): Detail {
  const kind = whole.nodes.get(key)?.kind, least = kind === "unit" || kind === STUDIO_ROOT ? 1 : 3;
  for (const detail of [1, 2, 3, 4] as const) {
    if (detail >= least && detail >= showing.detail && treeAt(whole, { ...showing, detail }).nodes.has(key)) return detail;
  }
  return showing.detail;
}

/** Lays out a level of the tree. `near`: seen from close enough for the nodes that open in place. */
export type Arrange = (shown: StudioTree, opened: ReadonlySet<string>, detail: Detail, near: boolean) => { layout: StudioLayout };

/** Everything that is open, at the closest level where it fits; cut, when by little it does not where bots are drawn. */
export function wholeView(whole: StudioTree, showing: Showing, choice: OpenedChoice, person: string | undefined, size: Size, arrange: Arrange = (shown, opened, detail) => ({ layout: layoutTree(shown, opened, sizeAt(detail, showing.screens)) })): { view: View; bounds: Box; detail: Detail } {
  const at = (detail: Detail) => {
    const now = { ...showing, detail }, { layout } = arrange(treeAt(whole, now), openedAt(whole, { ...now, choice, person }), detail, detail === 3);
    const { bounds } = layout, fits = fitScale(bounds, size);
    return { fits, detail, bounds, boxes: layout.boxes, view: centred(bounds, size, Math.min(fits, SCALES[detail].most)) };
  };
  const close = at(3);
  if (close.fits >= SCALES[3].least) return close;
  const named = at(2), { least } = SCALES[2];
  if (named.fits >= least) return named;
  const over = (length: number, room: number) => (length * least) / (room - FIT_MARGIN * 2);
  const company = named.boxes.get(whole.root);
  if (company && size.width >= NARROW && Math.max(over(named.bounds.width, size.width), over(named.bounds.height, size.height)) <= A_LITTLE_OVER) {
    return { ...named, view: cut(named.bounds, company, size, least) };
  }
  return at(1);
}
