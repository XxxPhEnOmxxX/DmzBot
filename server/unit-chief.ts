// Whom a group's coordinator leads (ADR 0033): the bots of its own group and of those below, never a sibling's or one
// above. Read at check time from the structure, so a coordinator moved or replaced leads nothing it did a moment ago.
// Leading says which bots; what may be done to them still takes the turn's authority (host/internal-turn-gate.ts).
import { tagsEveryone } from "../shared/everyone-mention.ts";
import { chiefLevel } from "./chief-level.ts";
import { canReach } from "./peer-roster.ts";
import { coordinatesGroup, unitStructure } from "./unit-access.ts";

export type UnitBot = { id: string; unitId?: string; hidden?: boolean; defaultBot?: unknown };

/** The groups from a bot's own up to the top, archived ones left out. */
function above(unitId: string | undefined): string[] {
  const units = unitStructure()?.units, line: string[] = [];
  for (let at: string | null = unitId ?? null; at !== null && units?.has(at) && !line.includes(at); at = units.get(at)!.parentId) {
    if (!units.get(at)!.archived) line.push(at);
  }
  return line;
}

export function coordinates(from: UnitBot, target: UnitBot): boolean {
  const mine = from.unitId;
  if (!mine || from.hidden || from.id === target.id || target.defaultBot) return false;
  return unitStructure()?.coordinators?.get(mine) === from.id && above(target.unitId).includes(mine);
}

/** The coordinators that lead `bot`, the one of its own group first. */
export function coordinatorsOf<T extends UnitBot>(bots: readonly T[], bot: UnitBot): T[] {
  const coordinators = unitStructure()?.coordinators;
  return above(bot.unitId).flatMap((unitId) => bots.filter((one) => one.id === coordinators?.get(unitId) && coordinates(one, bot)));
}

/** The coordinator of the nearest group all of these bots are under; none when one has no group or sits elsewhere. */
export function commonCoordinator<T extends UnitBot>(bots: readonly T[], memberIds: readonly string[]): T | undefined {
  const [first, ...others] = bots.filter((bot) => !bot.hidden && memberIds.includes(bot.id)).map((bot) => above(bot.unitId));
  const nearest = first?.find((unitId) => others.every((line) => line.includes(unitId)));
  const lead = nearest ? unitStructure()?.coordinators?.get(nearest) : undefined;
  return bots.find((bot) => bot.id === lead && !bot.hidden);
}

/** The coordinators over a bot's group, nearest first: what an open screen needs to find the one over several bots. */
export function leadIds(unitId: string | undefined): string[] {
  const coordinators = unitStructure()?.coordinators;
  return above(unitId).flatMap((id) => coordinators?.get(id) ?? []);
}

/** For the one bot an @everyone line from the Team map reaches with no Chief (map-composer.ts). It goes in that turn's own
 * text, so no other turn pays for it. */
export function everyoneNote(bot: UnitBot, text: string): string {
  const leads = Boolean(bot.defaultBot) || (Boolean(bot.unitId) && unitStructure()?.coordinators?.get(bot.unitId!) === bot.id);
  return leads && tagsEveryone(text)
    ? "\n\n[This @everyone line came to you alone: decide who it concerns, hand it with coordinate_bots to those only, and do your own part.]" : "";
}

type TeamBot = UnitBot & Parameters<typeof canReach>[0];

export const OUTSIDE_BRANCH = "that bot is not in your group or in one below it";

/** Whether a bot holds the tools that look after a team: a Chief's, or a coordinator's over its group. */
export function holdsTeamTools(bot: TeamBot | null | undefined): boolean {
  if (!bot) return false;
  return chiefLevel(bot) || coordinatesGroup(bot);
}

/** Whether one of those tools may act on `target`. `rule` is the tool's own rule for a Chief; a coordinator adds its
 * branch and no more, so sharing a section with a bot gives a coordinator nothing over it. Reach stays as it is. */
export function manages<T extends TeamBot>(from: T, target: T, rule: (from: T, target: T) => boolean): boolean {
  return (chiefLevel(from) && rule(from, target)) || (coordinates(from, target) && canReach(from, target));
}

/** `manages` for a change of setup (profile, model, skills): a coordinator's branch also holds the bots shown to other
 * people, which only the person's card changes (peer-roster.ts setupChangeCovered). Never for deleting one. */
export function managesSetup<T extends TeamBot>(from: T, target: T, rule: (from: T, target: T) => boolean): boolean {
  return manages(from, target, rule) || (!target.hidden && coordinates(from, target));
}
