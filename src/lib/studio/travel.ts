// Where the camera goes to show a place, or everything, given that the size of the nodes changes with the zoom
// (2026-12-27-86).
import { STUDIO_ROOT } from "../../../shared/studio";
import { centred, fitScale, type View } from "./camera";
import { openedAt, sizeAt, treeAt, type Detail, type Showing } from "./detail";
import { layoutTree, type Box, type Size, type StudioLayout } from "./layout";
import type { OpenedChoice } from "./opened";
import type { StudioTree } from "./tree";

/** Zooms that give each level coming from any other: a comfortable one, the least and the most. */
const SCALES: Record<Detail, { good: number; least: number; most: number }> = {
  1: { good: 0.4, least: 0, most: 0.46 }, 2: { good: 0.64, least: 0.54, most: 0.74 }, 3: { good: 1, least: 0.82, most: 1.12 }, 4: { good: 1.3, least: 1.2, most: 1.7 },
};
export const scaleFor = (detail: Detail): number => SCALES[detail].good;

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

/** Everything that is open, at the closest level where it fits. */
export function wholeView(whole: StudioTree, showing: Showing, choice: OpenedChoice, person: string | undefined, size: Size, arrange: Arrange = (shown, opened, detail) => ({ layout: layoutTree(shown, opened, sizeAt(detail, showing.screens)) })): { view: View; bounds: Box; detail: Detail } {
  const at = (detail: Detail) => {
    const now = { ...showing, detail }, { bounds } = arrange(treeAt(whole, now), openedAt(whole, { ...now, choice, person }), detail, detail === 3).layout, fits = fitScale(bounds, size);
    return { fits, detail, bounds, view: centred(bounds, size, Math.min(fits, SCALES[detail].most)) };
  };
  for (const detail of [3, 2] as const) {
    const found = at(detail);
    if (found.fits >= SCALES[detail].least) return found;
  }
  return at(1);
}
