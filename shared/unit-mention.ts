// @<group name>: a room line that tags one reaches each of its bots in that room. One rule for the server, which routes
// the line, and the renderer, which draws the tag and lists it. `groupOf` names a member's group (D6).
import { isMentionBoundary, isMentionNameContinuation } from "./mention-boundary.ts";

type Member = { name: string; hidden?: boolean };

export type GroupOf<T> = (member: T) => string | null | undefined;

/** Each group with a visible member, in member order. A tag with the name of a member is no tag: that name is the
 * member's. */
export function taggableUnits<T extends Member>(members: readonly T[], groupOf?: GroupOf<T>): Array<{ name: string; members: T[] }> {
  const visible = members.filter((member) => !member.hidden && member.name.trim());
  const taken = new Set(visible.map((member) => member.name.trim().toLowerCase()));
  const byName = new Map<string, { name: string; members: T[] }>();
  for (const member of visible) {
    const name = groupOf?.(member)?.trim();
    if (!name || taken.has(name.toLowerCase())) continue;
    const unit = byName.get(name.toLowerCase()) ?? { name, members: [] };
    unit.members.push(member);
    byName.set(name.toLowerCase(), unit);
  }
  return [...byName.values()];
}

/** The named groups @-tagged in `text`, once each in canonical casing. A bot with the exact same name (or a longer
 * matching name like "@Sales Lead") wins over the group tag. */
export function mentionedUnitNames(
  text: string,
  unitNames: readonly string[],
  botNames: readonly string[] = [],
): string[] {
  const taken = new Set(botNames.map((name) => name.trim().toLowerCase()).filter(Boolean));
  const cleanUnits = [...new Set(unitNames.map((name) => name.trim()).filter(Boolean))]
    .filter((name) => !taken.has(name.toLowerCase()));
  if (!cleanUnits.length) return [];
  const candidates = [
    ...cleanUnits.map((name) => ({ name, unit: name as string | null })),
    ...botNames.map((name) => name.trim()).filter(Boolean).map((name) => ({ name, unit: null as string | null })),
  ].sort((a, b) => b.name.length - a.name.length);
  const tagged: string[] = [];
  for (let at = text.indexOf("@"); at !== -1; at = text.indexOf("@", at + 1)) {
    if (!isMentionBoundary(text, at)) continue;
    const rest = text.slice(at + 1);
    const hit = candidates.find(({ name }) => rest.slice(0, name.length).toLowerCase() === name.toLowerCase()
      && !isMentionNameContinuation(rest.slice(name.length)));
    if (hit?.unit && !tagged.includes(hit.unit)) tagged.push(hit.unit);
  }
  return tagged;
}

/** The members of each group the line @-tags, once each. The longest known name wins, so "@Design Lead" is the
 * bot of that name and not the Design group. */
export function unitMentions<T extends Member>(text: string, members: readonly T[], groupOf?: GroupOf<T>): T[] {
  const units = taggableUnits(members, groupOf);
  if (!units.length) return [];
  const names = [
    ...units.map((unit) => ({ name: unit.name, members: unit.members })),
    ...members.filter((member) => !member.hidden && member.name.trim()).map((member) => ({ name: member.name, members: [] as T[] })),
  ].sort((a, b) => b.name.length - a.name.length);
  const tagged: T[] = [];
  for (let at = text.indexOf("@"); at !== -1; at = text.indexOf("@", at + 1)) {
    if (!isMentionBoundary(text, at)) continue;
    const rest = text.slice(at + 1);
    const hit = names.find(({ name }) => rest.slice(0, name.length).toLowerCase() === name.toLowerCase()
      && !isMentionNameContinuation(rest.slice(name.length)));
    for (const member of hit?.members ?? []) if (!tagged.includes(member)) tagged.push(member);
  }
  return tagged;
}
