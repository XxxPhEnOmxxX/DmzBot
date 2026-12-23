// Which steps of an entry channel's flow may follow which, from the catalog alone: no type is named here. It only keeps
// the page from offering what cannot work; the server's validator has the last word.
import { type CatalogNode, type ChannelCatalog, type FlowDocument, type FlowNode, type FlowStage, waysOut } from "../../shared/event-channel";
import type { ChannelEdit } from "../../shared/event-channel-edits";

export type LinkRefusal = "ends" | "start" | "itself" | "cycle" | "needs-subject" | "cannot-link";

const WITH_SUBJECT: ReadonlySet<string> = new Set<FlowStage>(["followed", "gathered"]);

export const stepEntry = (catalog: ChannelCatalog, node: Pick<FlowNode, "type">): CatalogNode | undefined => catalog.lists.nodes.find(({ name }) => name === node.type);
/** The step a link leaves, without its way out. */
export const stepOf = (from: string): string => from.split(".")[0]!;
export const nodeById = (flow: FlowDocument, id: string): FlowNode | undefined => flow.nodes.find((node) => node.id === id);
export const endsFlow = (entry: CatalogNode | undefined): boolean => Boolean(entry && entry.start === null && Object.values(entry.gives).every((stage) => stage === null));

/** Where each way out of a step starts: "rules.done" for a named one, "gather" for the only one, none where the flow ends. */
export function waysFrom(catalog: ChannelCatalog, node: FlowNode): string[] {
  const entry = stepEntry(catalog, node);
  if (!entry || endsFlow(entry)) return [];
  return waysOut(entry.ways, node)?.map((way) => `${node.id}.${way}`) ?? [node.id];
}
export const targetOf = (flow: FlowDocument, from: string): string | undefined => flow.links.find(([one]) => one === from)?.[1];
const after = (flow: FlowDocument, id: string): string[] => flow.links.filter(([from]) => stepOf(from) === id).map(([, to]) => to);

/** What each step hands on, by the paths that lead to it. */
export function handedOn(catalog: ChannelCatalog, flow: FlowDocument): Map<string, Set<FlowStage>> {
  const given = new Map<string, Set<FlowStage>>();
  const hand = (id: string, stage: FlowStage | null | undefined) => {
    const seen = given.get(id) ?? new Set();
    if (!stage || seen.has(stage)) return;
    given.set(id, seen.add(stage));
    for (const to of after(flow, id)) { const node = nodeById(flow, to); if (node) hand(to, stepEntry(catalog, node)?.gives[stage]); }
  };
  for (const node of flow.nodes) hand(node.id, stepEntry(catalog, node)?.start);
  return given;
}

function leadsTo(flow: FlowDocument, from: string, to: string): boolean {
  const seen = new Set([from]);
  for (const id of seen) for (const next of after(flow, id)) seen.add(next);
  return seen.has(to);
}

/** Why a way out ("rules.done") may not lead to a step already there; null when it may. */
export function linkRefusal(catalog: ChannelCatalog, flow: FlowDocument, from: string, to: string): LinkRefusal | null {
  const id = stepOf(from), node = nodeById(flow, id), target = nodeById(flow, to);
  if (!node || !target) return "cannot-link";
  if (endsFlow(stepEntry(catalog, node))) return "ends";
  if (stepEntry(catalog, target)?.start) return "start";
  if (id === to) return "itself";
  if (leadsTo(flow, to, id)) return "cycle";
  const seen = new Set<string>();
  const refused = (at: string, stage: FlowStage): LinkRefusal | null => {
    const entry = nodeById(flow, at) && stepEntry(catalog, nodeById(flow, at)!);
    if (!entry || seen.has(`${at} ${stage}`)) return null;
    seen.add(`${at} ${stage}`);
    if (!Object.hasOwn(entry.gives, stage)) return !WITH_SUBJECT.has(stage) && Object.keys(entry.gives).every((one) => WITH_SUBJECT.has(one)) ? "needs-subject" : "cannot-link";
    const next = entry.gives[stage];
    return next ? after(flow, at).reduce<LinkRefusal | null>((why, one) => why ?? refused(one, next), null) : null;
  };
  return [...handedOn(catalog, flow).get(id) ?? []].reduce<LinkRefusal | null>((why, stage) => why ?? refused(to, stage), null);
}

/** The types a new step after this way out may have; with no way out, the ones a flow begins with. */
export function nextTypes(catalog: ChannelCatalog, flow: FlowDocument, from: string | null): CatalogNode[] {
  if (from === null) return catalog.lists.nodes.filter(({ start }) => start !== null);
  const node = nodeById(flow, stepOf(from));
  if (!node || endsFlow(stepEntry(catalog, node))) return [];
  const stages = [...handedOn(catalog, flow).get(node.id) ?? []];
  return catalog.lists.nodes.filter(({ start, gives }) => start === null && stages.every((stage) => Object.hasOwn(gives, stage)));
}

export function newStepId(flow: FlowDocument, type: string): string {
  let id = type;
  for (let count = 2; nodeById(flow, id); count++) id = `${type}-${count}`;
  return id;
}

/** A new step after a way out. What followed goes after the new one when it may, and is left unlinked when it may not. */
export function addStep(catalog: ChannelCatalog, flow: FlowDocument, from: string | null, type: string): ChannelEdit[] {
  const node: FlowNode = { id: newStepId(flow, type), type }, edits: ChannelEdit[] = [{ add: node }];
  if (from === null) return edits;
  edits.push({ link: [from, node.id] });
  const followed = targetOf(flow, from), [way] = waysFrom(catalog, node);
  if (followed === undefined || way === undefined) return edits;
  const added: FlowDocument = { ...flow, nodes: [...flow.nodes, node], links: [...flow.links.filter(([one]) => one !== from), [from, node.id]] };
  return linkRefusal(catalog, added, way, followed) === null ? [...edits, { link: [way, followed] }] : edits;
}
