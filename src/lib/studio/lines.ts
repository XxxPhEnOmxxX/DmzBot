// The lines between nodes that are not one under the other (2026-12-27-86): permissions, and in the look of activity the
// work under way. From afar those between two units are one line with a count; opening either side parts them.
import { nodeId, type StudioLink, type StudioView } from "../../../shared/studio";
import type { TeamMapSnapshot } from "@/lib/team-map";
import type { StudioLook } from "./detail";
import type { StudioTree } from "./tree";

export interface DrawnLink {
  /** Keys of nodes that are drawn. */
  from: string;
  to: string;
  count: number;
  /** The state all of them share, or "mixed". */
  state: string;
  inUse: boolean;
  /** Some go one way and some the other. */
  both: boolean;
  links: readonly StudioLink[];
}

/** One that ended lets nothing through any more. */
const ENDED = "ended";

/** Where a node is told on the map: its places that are drawn, or the nearest node above each that is. */
const shownIn = (tree: StudioTree, drawn: Pick<ReadonlySet<string>, "has">) => (id: string) => (tree.places.get(id) ?? []).flatMap((place) => {
  let key: string | null = place;
  while (key !== null && !drawn.has(key)) key = tree.nodes.get(key)!.parent;
  return key === null ? [] : [{ key, itself: key === place }];
});
type ShownAt = ReturnType<typeof shownIn>;

/** The two ends of one line, from the place that shows the node itself; null when one is not on the map, or when both
 * are inside one closed node. */
function endsOf(shownAt: ShownAt, a: string, b: string): { from: string; to: string } | null {
  const froms = shownAt(a), tos = shownAt(b);
  if (!froms.length || !tos.length || froms.some(({ key }) => tos.some((to) => to.key === key))) return null;
  return { from: (froms.find(({ itself }) => itself) ?? froms[0]!).key, to: (tos.find(({ itself }) => itself) ?? tos[0]!).key };
}

/** The lines to draw. `tree` is the whole one and `drawn` holds the keys that are on the map: an end out of it is told
 * by the nearest node above that is. Out of the look of links there are only those of `focus`, the id of a node, and
 * the ones in `inUse`, by the link's id. */
export function drawnLinks(view: Pick<StudioView, "links">, tree: StudioTree, drawn: Pick<ReadonlySet<string>, "has">, look: StudioLook, focus: string | null, inUse: ReadonlySet<string>): DrawnLink[] {
  const shownAt = shownIn(tree, drawn);
  const groups = new Map<string, { from: string; to: string; both: boolean; links: StudioLink[] }>();
  for (const link of view.links) {
    if (link.state === ENDED) continue;
    const ends = endsOf(shownAt, link.from, link.to);
    if (!ends) continue;
    const { from, to } = ends;
    const ofFocus = focus !== null && [link.from, link.to, tree.nodes.get(from)!.id, tree.nodes.get(to)!.id].includes(focus);
    if (look !== "links" && !ofFocus && !inUse.has(link.id)) continue;
    const back = groups.get(`${to}\n${from}`), group = back ?? groups.get(`${from}\n${to}`);
    if (!group) { groups.set(`${from}\n${to}`, { from, to, both: false, links: [link] }); continue; }
    group.links.push(link);
    if (back) group.both = true;
  }
  return [...groups.values()].map(({ links, ...line }) => ({
    ...line, links, count: links.length, state: links.every(({ state }) => state === links[0]!.state) ? links[0]!.state : "mixed", inUse: links.some(({ id }) => inUse.has(id)),
  }));
}

/** Work one bot handed to another, by node ids. */
export interface Handed {
  from: string;
  to: string;
  /** It waits for its turn. */
  queued?: true;
}

/** The work under way, from what `/api/team-map` answers: that already leaves out what the person may not see. */
export function handedNow({ running, queued }: Pick<TeamMapSnapshot, "running" | "queued">): Handed[] {
  const ends = ({ sourceBotId, targetBotId }: { sourceBotId: string; targetBotId: string }) => ({ from: nodeId("bot", sourceBotId), to: nodeId("bot", targetBotId) });
  return [...running.map(ends), ...queued.map((one) => ({ ...ends(one), queued: true as const }))];
}

/** The work that both ends of are in the reading. */
export const workIn = (tree: StudioTree, work: readonly Handed[]): Handed[] => work.filter(({ from, to }) => tree.places.has(from) && tree.places.has(to));

export interface DrawnWork extends Pick<DrawnLink, "from" | "to" | "count" | "both"> {
  /** All of it still waits. */
  queued: boolean;
  /** The node ids it is between. */
  ends: readonly (readonly [from: string, to: string])[];
}

/** Whether work running from one node to the other is told by this line. */
const carries = (link: DrawnLink, from: string, to: string): boolean => link.inUse && ((link.from === from && link.to === to) || (link.both && link.from === to && link.to === from));

/** The lines of the work itself, with or without a link that lets it through. What runs over one of `links` that is in
 * use, between the same two nodes, is told by that one: it is in `over`. */
export function drawnWork(tree: StudioTree, drawn: Pick<ReadonlySet<string>, "has">, work: readonly Handed[], links: readonly DrawnLink[]): { lines: DrawnWork[]; over: ReadonlySet<DrawnLink> } {
  const shownAt = shownIn(tree, drawn), over = new Set<DrawnLink>();
  const groups = new Map<string, { from: string; to: string; count: number; both: boolean; queued: boolean; ends: [string, string][] }>();
  for (const one of work) {
    const ends = endsOf(shownAt, one.from, one.to);
    if (!ends) continue;
    const { from, to } = ends, queued = one.queued === true;
    const through = queued ? undefined : links.find((link) => carries(link, from, to));
    if (through) { over.add(through); continue; }
    const back = groups.get(`${to}\n${from}`), group = back ?? groups.get(`${from}\n${to}`);
    if (!group) { groups.set(`${from}\n${to}`, { from, to, count: 1, both: false, queued, ends: [[one.from, one.to]] }); continue; }
    group.count++;
    group.queued &&= queued;
    group.ends.push([one.from, one.to]);
    if (back) group.both = true;
  }
  return { lines: [...groups.values()], over };
}

/** The links that let this work through: those between the two bots, or else those between the units or people they are
 * under. Work with no link of its own, such as inside one unit, uses none, and neither does what still waits. */
export function linksInUse(tree: StudioTree, links: readonly StudioLink[], work: readonly Handed[]): ReadonlySet<string> {
  const used = new Set<string>(), active = links.filter(({ state }) => state === "active");
  const under = (end: string, id: string) => (tree.places.get(id) ?? []).some((key) => (tree.places.get(end) ?? []).some((above) => key === above || key.startsWith(`${above}/`)));
  for (const { from, to, queued } of work) {
    if (queued) continue;
    const own = active.filter((link) => link.from === from && link.to === to);
    for (const { id } of own.length ? own : active.filter((link) => under(link.from, from) && under(link.to, to))) used.add(id);
  }
  return used;
}
