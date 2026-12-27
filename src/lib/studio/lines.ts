// The lines of permission between nodes that are not one under the other (2026-12-27-86). From afar the links between
// two units are one line with a count; opening either side parts them.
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

/** The lines to draw. `tree` is the whole one and `drawn` holds the keys that are on the map: an end out of it is told
 * by the nearest node above that is. Out of the look of links there are only those of `focus`, the id of a node, and
 * the ones in `inUse`, by the link's id. */
export function drawnLinks(view: Pick<StudioView, "links">, tree: StudioTree, drawn: Pick<ReadonlySet<string>, "has">, look: StudioLook, focus: string | null, inUse: ReadonlySet<string>): DrawnLink[] {
  const shownAt = (id: string) => (tree.places.get(id) ?? []).flatMap((place) => {
    let key: string | null = place;
    while (key !== null && !drawn.has(key)) key = tree.nodes.get(key)!.parent;
    return key === null ? [] : [{ key, itself: key === place }];
  });
  const groups = new Map<string, { from: string; to: string; both: boolean; links: StudioLink[] }>();
  for (const link of view.links) {
    if (link.state === ENDED) continue;
    const froms = shownAt(link.from), tos = shownAt(link.to);
    // Both ends inside one closed node: nothing goes out of it.
    if (!froms.length || !tos.length || froms.some(({ key }) => tos.some((to) => to.key === key))) continue;
    // One line for each link, from the place that shows the node itself.
    const from = (froms.find(({ itself }) => itself) ?? froms[0]!).key, to = (tos.find(({ itself }) => itself) ?? tos[0]!).key;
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
export interface Handed { from: string; to: string }

/** The work going on now, from what `/api/team-map` answers. */
export const handedNow = ({ running }: Pick<TeamMapSnapshot, "running">): Handed[] => running.map(({ sourceBotId, targetBotId }) => ({ from: nodeId("bot", sourceBotId), to: nodeId("bot", targetBotId) }));

/** The links that let this work through: those between the two bots, or else those between the units or people they are
 * under. Work with no link of its own, such as inside one unit, has no line. */
export function linksInUse(tree: StudioTree, links: readonly StudioLink[], work: readonly Handed[]): ReadonlySet<string> {
  const used = new Set<string>(), active = links.filter(({ state }) => state === "active");
  const under = (end: string, id: string) => (tree.places.get(id) ?? []).some((key) => (tree.places.get(end) ?? []).some((above) => key === above || key.startsWith(`${above}/`)));
  for (const { from, to } of work) {
    const own = active.filter((link) => link.from === from && link.to === to);
    for (const { id } of own.length ? own : active.filter((link) => under(link.from, from) && under(link.to, to))) used.add(id);
  }
  return used;
}
