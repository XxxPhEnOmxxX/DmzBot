// The group filter of the lists (ADR 0014): a group takes its own bots and those of every group below it. It only
// narrows what the person already sees.
import { t } from "@/lib/i18n";
import type { OrgUnitView } from "../../shared/org";

export interface GroupOption { id: string; label: string }
/** The choice that takes the bots in no group. */
export const NO_GROUP = "\u0000none";
type Grouped = { unitId?: string; hidden?: boolean };

/** The group and the ones above it, the group first. */
function lineage(units: readonly OrgUnitView[], id: string | undefined): OrgUnitView[] {
  const line: OrgUnitView[] = [];
  for (let at = units.find((unit) => unit.id === id); at && !line.includes(at); at = units.find((unit) => unit.id === at!.parentId)) line.push(at);
  return line;
}

export const inGroup = (units: readonly OrgUnitView[], bot: Grouped | undefined, group: string): boolean => {
  if (group === NO_GROUP) return Boolean(bot) && !lineage(units, bot!.unitId).length;
  return lineage(units, bot?.unitId).some((unit) => unit.id === group);
};

/** The groups worth choosing: those holding a bot that is shown, named "Parent / Child". */
export function groupOptions(units: readonly OrgUnitView[], bots: readonly Grouped[]): GroupOption[] {
  const held = new Set(bots.filter((bot) => !bot.hidden).flatMap((bot) => lineage(units, bot.unitId).map((unit) => unit.id)));
  const options = units.filter((unit) => held.has(unit.id))
    .map((unit) => ({ id: unit.id, label: lineage(units, unit.id).reverse().map((one) => one.name).join(" / ") }))
    .sort((a, b) => a.label.localeCompare(b.label));
  const loose = bots.some((bot) => !bot.hidden && !lineage(units, bot.unitId).length);
  return options.length && loose ? [...options, { id: NO_GROUP, label: t("automations.noGroup") }] : options;
}
