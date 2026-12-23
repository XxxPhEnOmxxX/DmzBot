import type { FlowDocument } from "../../../shared/event-channel.ts";
import { waysOut } from "../../../shared/event-channel.ts";
import { channelCatalog } from "../catalog.ts";
import { validateFlow } from "../format.ts";
import type { ChannelLists } from "../registry/contract.ts";

/** "step > type" for each type the catalog alone says may come next, as the page works it out. */
export function offered(flow: FlowDocument, lists: ChannelLists): string[] {
  const { nodes } = channelCatalog(lists).lists, entry = (id: string) => nodes.find(({ name }) => name === flow.nodes.find((node) => node.id === id)!.type)!;
  const given = new Map<string, Set<string>>();
  const hand = (id: string, stage: string | null | undefined) => {
    if (!stage || given.get(id)?.has(stage)) return;
    given.set(id, (given.get(id) ?? new Set()).add(stage));
    for (const [from, to] of flow.links) if (from.split(".")[0] === id) hand(to, entry(to).gives[stage as keyof ReturnType<typeof entry>["gives"]]);
  };
  for (const { id } of flow.nodes) hand(id, entry(id).start);
  return [...given].flatMap(([id, stages]) => nodes.filter(({ start, gives }) => start === null && [...stages].every((stage) => Object.hasOwn(gives, stage))).map(({ name }) => `${id} > ${name}`)).sort();
}

/** The same, by trying each: a type is refused when the validator says that it cannot come there. */
export function accepted(flow: FlowDocument, lists: ChannelLists): string[] {
  return flow.nodes.flatMap(({ id, type }) => {
    const { links } = lists.nodes.find(({ name }) => name === type)!;
    if (!links.start && links.takes.every((stage) => links.gives(stage) === null)) return [];
    const way = waysOut(links.ways, flow.nodes.find((node) => node.id === id)!)?.[0], from = way === undefined ? id : `${id}.${way}`;
    return lists.nodes.filter((next) => {
      if (next.links.start) return false;
      const tried = { ...flow, nodes: [...flow.nodes, { ...next.examples.valid, id: "tried", type: next.name }], links: [...flow.links.filter(([one]) => one !== from), [from, "tried"]] };
      const check = validateFlow(tried, lists);
      return check.ok || !check.problems.some(({ code, node, option }) => node === "tried" && option === undefined && (code === "cannot-link" || code === "needs-subject"));
    }).map(({ name }) => `${id} > ${name}`);
  }).sort();
}
