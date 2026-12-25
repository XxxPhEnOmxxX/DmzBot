// The groups as a tree with the bots this person sees in them (ADR 0014). A bot in no group, or in one that is gone, is
// not in the tree; nothing is counted, so a group holding only bots the person does not see looks like an empty one.
import type { OrgUnitView } from "../../shared/org";

export interface OrgNode<B> { unit: OrgUnitView; units: OrgNode<B>[]; bots: B[] }

const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name);

export function orgTree<B extends { name: string; unitId?: string; hidden?: boolean }>(
  units: readonly OrgUnitView[], bots: readonly B[], { onlyWithBots = false }: { onlyWithBots?: boolean } = {},
): OrgNode<B>[] {
  const inside = (parentId: string | null): OrgNode<B>[] => units.filter((unit) => unit.parentId === parentId).sort(byName)
    .map((unit) => ({ unit, units: inside(unit.id), bots: bots.filter((bot) => !bot.hidden && bot.unitId === unit.id).sort(byName) }))
    .filter((node) => !onlyWithBots || node.units.length > 0 || node.bots.length > 0);
  return inside(null);
}
