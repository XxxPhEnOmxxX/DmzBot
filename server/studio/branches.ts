// What a closed branch says of what its bot, or its person, has (2026-12-27-85): the names, by family. With 300 bots of 20 items the whole
// reading went over the megabyte of the spec, so the items come whole only for the branches that are open.
import { studioItemId, type StudioItem, type StudioNode } from "../../shared/studio.ts";

const FOLDED = /^(?:bot|person):/u, COUNTED = "person:";
const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** `nodes` and `items` with the items of the bots and the people out of `open` turned into names on their node, or into how many
 * they are on a person's. Only what is already in
 * the reading goes in, so an id in `open` that the person does not see says nothing. */
export function foldBranches(nodes: readonly StudioNode[], items: readonly StudioItem[], open: ReadonlySet<string>): { nodes: StudioNode[]; items: StudioItem[] } {
  const kept: StudioItem[] = [], closed = new Map<string, StudioItem[]>();
  for (const item of items) {
    if (!FOLDED.test(item.holder) || open.has(item.holder)) kept.push(item);
    else closed.set(item.holder, [...closed.get(item.holder) ?? [], item]);
  }
  const told = (list: readonly StudioItem[]): NonNullable<StudioNode["has"]> => {
    const has: NonNullable<StudioNode["has"]> = {};
    for (const { id, holder, family, name } of list.toSorted((a, b) => byText(a.id, b.id))) {
      const start = studioItemId(holder, family, "");
      if (!id.startsWith(start)) throw new Error(`the item ${id} is not named by its holder and family`);
      const key = id.slice(start.length);
      (has[family] ??= []).push(key === name ? name : [name, key]);
    }
    return has;
  };
  const counted = (list: readonly StudioItem[]): NonNullable<StudioNode["counts"]> => {
    const counts: NonNullable<StudioNode["counts"]> = {};
    for (const { family } of list) counts[family] = (counts[family] ?? 0) + 1;
    return counts;
  };
  return { items: kept, nodes: nodes.map((node) => {
    const mine = closed.get(node.id);
    return !mine ? node : node.id.startsWith(COUNTED) ? { ...node, counts: counted(mine) } : { ...node, has: told(mine) };
  }) };
}
