// What a bot's group lets it reach (ADR 0014, item 3; 2026-12-13-11 F5): one place for the rule between groups, asked by
// canReach (peer-roster.ts). It only ever narrows: the audiences decide first.
// Only two bots that both have a group, in different groups, are held. A person's own DmzBot has no group.
import type { UnitOverview, UnitWallRule } from "./peer-roster.ts";

/** "open": any group reaches any group. "coordinators": a group's coordinator reaches another group's coordinator.
 * "closed": groups stay apart. Under all three a coordinator reaches its own group and those below it. */
export const UNIT_REACHES = ["open", "coordinators", "closed"] as const;
export type UnitReach = (typeof UNIT_REACHES)[number];
export const UNIT_REACH_DEFAULT: UnitReach = "coordinators";

export interface UnitWallSource {
  reach(): UnitReach;
  units(): ReadonlyMap<string, { parentId: string | null }>;
  /** Group id to the id of its coordinator. */
  coordinators(): ReadonlyMap<string, string>;
}

type Placed = { id: string; unitId?: string };

/** Null when the rule lets `from` hand work to `target`, else the setting that stops it. */
export function unitWall(from: Placed, target: Placed, source: UnitWallSource): Exclude<UnitReach, "open"> | null {
  const mine = from.unitId, theirs = target.unitId;
  if (!mine || !theirs || mine === theirs) return null;
  const coordinators = source.coordinators(), units = source.units();
  if (coordinators.get(mine) === from.id) {
    for (let at: string | null = theirs; at !== null; at = units.get(at)?.parentId ?? null) if (at === mine) return null;
  }
  const reach = source.reach();
  if (reach === "open") return null;
  return reach === "coordinators" && coordinators.get(mine) === from.id && coordinators.get(theirs) === target.id ? null : reach;
}

export function createUnitWall(source: UnitWallSource): UnitWallRule {
  return {
    allows: (from, target) => unitWall(from, target, source) === null,
    refusal(from, target, name) {
      const wall = unitWall(from, target, source);
      if (!wall) return null;
      const why = wall === "closed" ? "this installation keeps the bots of different groups apart"
        : "bots of different groups reach each other only through their groups' coordinators";
      return `${name} is in another group, and ${why}, so nothing was sent. Tell the person in one plain sentence: "${name} is in another group and can't be reached from here; whoever manages groups can change that in Settings, Groups."`;
    },
    overview(bot): UnitOverview | undefined {
      const mine = bot.unitId, reach = source.reach();
      if (!mine || reach === "open") return undefined;
      const coordinator = source.coordinators().get(mine);
      if (coordinator === bot.id) return reach === "coordinators" ? "crosses" : "below";
      return reach === "coordinators" && coordinator ? "through" : "only";
    },
    line(bot) {
      const mine = bot.unitId, reach = source.reach();
      if (!mine || reach === "open") return "";
      const coordinator = source.coordinators().get(mine);
      if (coordinator === bot.id) {
        return reach === "coordinators" ? "You coordinate your group: you reach it, the groups below it, and other groups through their coordinators."
          : "You coordinate your group: you reach it and the groups below it, and no other group.";
      }
      if (reach === "closed") return "Groups don't hand work to each other: work with your group's bots, and tell the person when something needs another group.";
      return coordinator ? "Bots of other groups are reached through coordinators: hand work for another group to your group's coordinator."
        : "Your group has no coordinator, so bots of other groups can't be reached: tell the person when something needs one.";
    },
  };
}
