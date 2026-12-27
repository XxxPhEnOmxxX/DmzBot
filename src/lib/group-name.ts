import { t } from "./i18n";
import type { SearchHit } from "./search-hit";
import { localizedTaskTitle } from "./task-title";

const DEFAULT_TEAM_COLLISION = /^Everyone(?: (\d+))?$/;
const TEAM_BULLETIN = "Default all-team coordination group. Use threads here to coordinate and keep everyone aligned.";

/** The server names the all-team default group "Everyone" in English (or "Everyone Group" / "Everyone N" on name
 * collision) so it is one stable name on disk; render it in the viewer's language unless someone renamed it. */
export function groupDisplayName(group: { name: string; defaultKind?: "team" | "unit" }): string {
  if (group.defaultKind !== "team") return group.name;
  if (group.name === "Everyone" || group.name === "Everyone Group") return t("team.defaultGroup.teamHub");
  const numbered = DEFAULT_TEAM_COLLISION.exec(group.name);
  if (numbered?.[1]) return `${t("team.defaultGroup.teamHub")} ${numbered[1]}`;
  return group.name;
}

/** The all-team default group saves its opening bulletin in English; show it in the viewer's language while its first
 * line is still that English. An edited or cleared bulletin is shown as written. */
export function groupDisplayBulletin(group: { bulletin: string }): string {
  const newline = group.bulletin.indexOf("\n");
  const first = newline < 0 ? group.bulletin : group.bulletin.slice(0, newline);
  return first === TEAM_BULLETIN ? t("team.defaultGroup.teamBulletin") + group.bulletin.slice(first.length) : group.bulletin;
}

/** Where a search result was said, as the sidebar names it: the hit carries the stored names. */
export function searchHitPlace(hit: SearchHit, groups: ReadonlyArray<{ id: string; name: string; defaultKind?: "team" | "unit" }>): { name: string; task: string | undefined } {
  const group = hit.groupId ? groups.find((candidate) => candidate.id === hit.groupId) : undefined;
  return { name: group ? groupDisplayName(group) : hit.name, task: hit.task && localizedTaskTitle(hit.task) };
}
