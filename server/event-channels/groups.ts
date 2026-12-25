// Who is in a slot, read as it is now. A team is a department by the key it keeps when it is renamed; a group (ADR 0014)
// is named by its id and holds only its own bots, not those of the groups under it.
import type { SlotFilling } from "../../shared/event-channel-edits.ts";

export interface GroupWorld {
  /** Each department's key, by its name now. */
  departments: ReadonlyMap<string, string>;
  /** The name of each group that is not archived, by its id. */
  units: ReadonlyMap<string, string>;
  /** `owner`: the person whose own DmzBot it is. */
  bots: readonly { id: string; section?: string; unitId?: string; hidden?: boolean; owner?: string | null }[];
}

export function membersOf(filling: SlotFilling, { departments, units, bots }: GroupWorld): string[] {
  if ("bots" in filling) return [...new Set(filling.bots)].filter((id) => bots.some((bot) => bot.id === id));
  const inside = (bot: GroupWorld["bots"][number]): boolean => ("unit" in filling ? bot.unitId === filling.unit && units.has(filling.unit) : departments.get(bot.section?.trim() ?? "") === filling.team);
  return bots.filter((bot) => !bot.hidden && !bot.owner && inside(bot)).map(({ id }) => id);
}
