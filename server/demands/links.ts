import type { DemandLink, DemandLinkKind } from "../../shared/demands.ts";

export interface Wake { id: string; why: "dependency" }

/** Who waits for whom: a whole waits for its parts, and a dependent for what it depends on. */
const waits = (link: DemandLink): [waiting: string, on: string] | null =>
  link.kind === "part" ? [link.to, link.from] : link.kind === "depends" ? [link.from, link.to] : null;

/** Whether `start` ends up waiting for `target`. */
function waitsFor(links: readonly DemandLink[], start: string, target: string): boolean {
  const edges = links.map(waits).filter(edge => edge !== null);
  const seen = new Set<string>([start]);
  for (const id of seen) for (const [waiting, on] of edges) {
    if (waiting !== id) continue;
    if (on === target) return true;
    seen.add(on);
  }
  return false;
}

/** False when the link would make a demand wait for itself. `links` must hold every link reachable from both ends. */
export function canLink(links: readonly DemandLink[], from: string, to: string, kind: DemandLinkKind): boolean {
  if (from === to) return false;
  const edge = waits({ from, to, kind });
  return edge === null || !waitsFor(links, edge[1], edge[0]);
}

/** Some demand already waits for itself. */
export const hasCycle = (links: readonly DemandLink[]): boolean =>
  links.some(link => { const edge = waits(link); return edge !== null && waitsFor(links, edge[1], edge[0]); });

/** Who to wake now that `closed` is closed: each open demand that waited for it and waits for nothing else that is open.
 * `links` must also hold the other links of those that waited for it. */
export function onClosed(closed: { id: string }, links: readonly DemandLink[], isOpen: (id: string) => boolean): Wake[] {
  const edges = links.map(waits).filter(edge => edge !== null);
  const waiting = new Set(edges.filter(([, on]) => on === closed.id).map(([id]) => id));
  return [...waiting]
    .filter(id => isOpen(id) && !edges.some(([who, on]) => who === id && on !== closed.id && isOpen(on)))
    .map(id => ({ id, why: "dependency" as const }));
}
