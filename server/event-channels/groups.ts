// Who is in a slot, read as it is now. A group (ADR 0014) is named by its id and holds only its own bots, not those of
// the groups under it.
import type { SlotFilling } from "../../shared/event-channel-edits.ts";

export interface GroupWorld {
  /** The name of each group that is not archived, by its id. */
  units: ReadonlyMap<string, string>;
  /** `owner`: the person whose own DmzBot it is. */
  bots: readonly { id: string; unitId?: string; hidden?: boolean; owner?: string | null }[];
}

export function membersOf(filling: SlotFilling, { units, bots }: GroupWorld): string[] {
  if ("bots" in filling) return [...new Set(filling.bots)].filter((id) => bots.some((bot) => bot.id === id));
  return bots.filter((bot) => !bot.hidden && !bot.owner && bot.unitId === filling.unit && units.has(filling.unit)).map(({ id }) => id);
}
