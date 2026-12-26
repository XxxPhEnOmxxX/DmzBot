// The map's cards when they are the groups (2026-12-13-11): what each holds, and where a bot may be dropped.
import type { OrgUnitView, OrgView } from "../../shared/org";
import { t } from "./i18n";
import type { TeamMapBot, TeamMapSection } from "./team-map";

/** One card per group, its coordinator apart; the bots in none under "No group", whose key is "". */
export function buildGroupMapSections<T extends TeamMapBot>(bots: readonly T[], units: readonly OrgUnitView[]): TeamMapSection<T>[] {
  const known = new Set(units.map((unit) => unit.id)), held = new Map<string, T[]>();
  for (const bot of bots) {
    if (bot.hidden) continue;
    const key = bot.unitId && known.has(bot.unitId) ? bot.unitId : "";
    held.set(key, [...(held.get(key) ?? []), bot]);
  }
  const card = (key: string, name: string, coordinator?: string): TeamMapSection<T> => {
    const inside = held.get(key) ?? [];
    return { key, name, chiefs: inside.filter((bot) => bot.id === coordinator), members: inside.filter((bot) => bot.id !== coordinator) };
  };
  return [
    ...(held.has("") ? [card("", t("org.bots.noGroup"))] : []),
    ...units.map((unit) => card(unit.id, unit.name, unit.coordinatorId)),
  ];
}

/** Security: the server's rule for a move (routes/bot-unit.ts mayMoveBot), over what it says this person may move. It
 * refuses again whatever is sent. */
export function mayDropOnGroup(view: OrgView | null, everyBot: boolean, botId: string, to: string): boolean {
  const bot = view?.movable?.find((one) => one.id === botId);
  if (!view || !bot) return false;
  const from = bot.unitId ?? "";
  const manages = (id: string) => view.units.some((unit) => unit.id === id && unit.manages);
  return from !== to && (everyBot || (from !== "" && to !== "" && manages(from) && manages(to)));
}
