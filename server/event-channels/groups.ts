// Who is in a slot, read as it is now. A team is a department by the key it keeps when it is renamed.
import type { SlotFilling } from "../../shared/event-channel-edits.ts";

export interface GroupWorld {
  /** Each department's key, by its name now. */
  departments: ReadonlyMap<string, string>;
  /** `owner`: the person whose own DmzBot it is. */
  bots: readonly { id: string; section?: string; hidden?: boolean; owner?: string | null }[];
}

export function membersOf(filling: SlotFilling, { departments, bots }: GroupWorld): string[] {
  if ("bots" in filling) return [...new Set(filling.bots)].filter((id) => bots.some((bot) => bot.id === id));
  return bots.filter(({ section, hidden, owner }) => !hidden && !owner && departments.get(section?.trim() ?? "") === filling.team).map(({ id }) => id);
}
