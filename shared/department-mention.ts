// @<department or group name>: a room line that tags one reaches each of its bots in that room. One rule for the server,
// which routes the line, and the renderer, which draws the tag and lists it. `groupOf` names a member's group (D6).
import { isMentionBoundary, isMentionNameContinuation } from "./mention-boundary.ts";

type Member = { name: string; section?: string | null; hidden?: boolean };

/** The unnamed department has the name the roster gives it. */
export const departmentName = (section?: string | null): string => section?.trim() || "General";

export type GroupOf<T> = (member: T) => string | null | undefined;

/** Each department and group with a visible member, in member order; one of each with the same name is one tag. A tag
 * with the name of a member is no tag: that name is the member's. */
export function taggableDepartments<T extends Member>(members: readonly T[], groupOf?: GroupOf<T>): Array<{ name: string; members: T[] }> {
  const visible = members.filter((member) => !member.hidden && member.name.trim());
  const taken = new Set(visible.map((member) => member.name.trim().toLowerCase()));
  const departments = new Map<string, { name: string; members: T[] }>();
  for (const member of visible) {
    for (const name of [departmentName(member.section), groupOf?.(member)?.trim()]) {
      if (!name || taken.has(name.toLowerCase())) continue;
      const department = departments.get(name.toLowerCase()) ?? { name, members: [] };
      if (!department.members.includes(member)) department.members.push(member);
      departments.set(name.toLowerCase(), department);
    }
  }
  return [...departments.values()];
}

/** The named departments @-tagged in `text`, once each in canonical casing. A bot with the exact same name (or a longer
 * matching name like "@Sales Lead") wins over the department tag. */
export function mentionedDepartmentNames(
  text: string,
  departmentNames: readonly string[],
  botNames: readonly string[] = [],
): string[] {
  const taken = new Set(botNames.map((name) => name.trim().toLowerCase()).filter(Boolean));
  const cleanDepartments = [...new Set(departmentNames.map((name) => name.trim()).filter(Boolean))]
    .filter((name) => !taken.has(name.toLowerCase()));
  if (!cleanDepartments.length) return [];
  const candidates = [
    ...cleanDepartments.map((name) => ({ name, department: name as string | null })),
    ...botNames.map((name) => name.trim()).filter(Boolean).map((name) => ({ name, department: null as string | null })),
  ].sort((a, b) => b.name.length - a.name.length);
  const tagged: string[] = [];
  for (let at = text.indexOf("@"); at !== -1; at = text.indexOf("@", at + 1)) {
    if (!isMentionBoundary(text, at)) continue;
    const rest = text.slice(at + 1);
    const hit = candidates.find(({ name }) => rest.slice(0, name.length).toLowerCase() === name.toLowerCase()
      && !isMentionNameContinuation(rest.slice(name.length)));
    if (hit?.department && !tagged.includes(hit.department)) tagged.push(hit.department);
  }
  return tagged;
}

/** The members of each department the line @-tags, once each. The longest known name wins, so "@Design Lead" is the
 * bot of that name and not the Design department. */
export function departmentMentions<T extends Member>(text: string, members: readonly T[], groupOf?: GroupOf<T>): T[] {
  const departments = taggableDepartments(members, groupOf);
  if (!departments.length) return [];
  const names = [
    ...departments.map((department) => ({ name: department.name, members: department.members })),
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
