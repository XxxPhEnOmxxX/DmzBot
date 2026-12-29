// What leads an event to each slot of a flow, read from the flow every time: the filter the Studio shows on the line from
// a channel to a bot (2026-12-27-99). It is kept nowhere else, so it never says other than what the channel does.
import type { FlowDocument } from "../../shared/event-channel.ts";
import type { StudioFilter, StudioRule } from "../../shared/studio.ts";
import { graphOf, type FlowGraph } from "./registry/graph.ts";
import { channelLists } from "./registry/index.ts";

type Way = StudioRule[];
/** Null: more than are worth listing. */
type Ways = Way[] | null;

/** With more ways than these to one slot, nobody would read them, and choices in a row multiply them without end. */
const MOST = 40;

function once(ways: readonly Way[]): Ways {
  const kept = [...new Map(ways.map((way) => [JSON.stringify(way), way])).values()];
  return kept.length > MOST ? null : kept;
}

/** The rules asked at one way out of a step. */
function asked({ nodes }: FlowGraph, from: string, port: string): Way {
  const { node, entry } = nodes.get(from)!, ways = entry.links.ways;
  if (!ways || !("each" in ways)) return [];
  return (node[ways.each] as { when?: StudioRule[] }[]).find((one) => (one as Record<string, unknown>)[ways.name] === port)?.when ?? [];
}

/** By slot, each way there with the rules that must all hold; "all" when nothing is asked. Only the slots an event wakes:
 * one that lends its tools to a question is not here. A case that is reached only when those before it did not hold is told
 * by its own rules alone. */
export function routesTo(flow: FlowDocument): Record<string, StudioFilter> {
  const graph = graphOf(flow, channelLists), known = new Map<string, Ways>([[graph.start.node.id, [[]]]]);
  const into = (id: string): Ways => {
    const had = known.get(id);
    if (had !== undefined) return had;
    const found: Way[] = [];
    let ways: Ways = found;
    for (const { from, port } of graph.edges.filter(({ to }) => to === id)) {
      const before = into(from), rules = asked(graph, from, port);
      if (!before) { ways = null; break; }
      found.push(...before.map((way) => [...way, ...rules]));
    }
    ways = ways && once(ways);
    known.set(id, ways);
    return ways;
  };
  const slots = new Map<string, Ways>();
  for (const { node, entry } of graph.nodes.values()) {
    if (!entry.links.wakes) continue;
    const ways = into(node.id), by = node.by as string | undefined;
    for (const { slot, value } of node.to as { slot: string; value?: unknown }[]) {
      const had = slots.get(slot), more = ways?.map((way) => (by === undefined ? way : [...way, { field: by, is: "equals", value }])) ?? null;
      slots.set(slot, had === null || !more ? null : once([...had ?? [], ...more]));
    }
  }
  return Object.fromEntries([...slots].map(([slot, ways]) => [slot, ways === null ? "many" : ways.some((way) => way.length === 0) ? "all" : ways]));
}
