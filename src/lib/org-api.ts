// The client of /api/org: the groups as the Settings page reads and changes them.
import { identityDelete, identityGet, identityPatch, identityPost, identityPut, type Refusal } from "@/identity/identity-api";
import { t } from "@/lib/i18n";
import type { LocaleKey } from "@/locales";
import type { TeamComputersPayload } from "../../shared/team-computer";
import type { OrgLevel, OrgReach, OrgRole, OrgView, UnitDefaults } from "../../shared/org";

export interface UnitDraft { name: string; label: string; parentId: string | null; defaultLevel: OrgLevel }

/** The refusals the structure gives by name; any other is the client's own sentence for the status. */
const CODES = ["denied", "missing", "person", "name", "cycle", "depth", "units", "people", "not-empty", "outside", "responsible"];

export const orgErrorText = (refusal: Refusal): string =>
  refusal.code && CODES.includes(refusal.code) ? t(`org.error.${refusal.code}` as LocaleKey) : refusal.message;

const unit = (id: string) => `/api/org/units/${id}`;
export const loadOrg = () => identityGet<OrgView>("/api/org");
export interface UnitContext { text: string; updatedAt: number | null; previous: { version: number; text: string } | null; inheritedBytes: number; maxBytes: number }
export const loadContext = (id: string) => identityGet<UnitContext>(`${unit(id)}/context`);
export const saveContext = (id: string, text: string) => identityPut<UnitContext>(`${unit(id)}/context`, { text });
export const undoContext = (id: string, version: number) => identityPut<UnitContext>(`${unit(id)}/context`, { undo: version });
export interface GroupPauseState { paused: boolean; above: string | null }
export const loadGroupPause = (id: string) => identityGet<GroupPauseState>(`${unit(id)}/pause`);
export const saveGroupPause = (id: string, paused: boolean) => identityPut(`${unit(id)}/pause`, { paused });
export interface GroupSkillRow { name: string; groups?: string[] }
export const loadLibrarySkills = () => identityGet<{ skills: GroupSkillRow[] }>("/api/skills-library");
export const saveSkillGroups = (name: string, groups: string[]) => identityPatch(`/api/skills-library/${encodeURIComponent(name)}`, { groups });
export const loadGroupMemory = (id: string) => identityGet<{ entries: unknown[] }>(`/api/team-memory?unit=${id}`);
export const loadTeamComputers = () => identityGet<TeamComputersPayload>("/api/team-computers");
export const assignGroupComputer = (id: string, to: { unit: string } | { section: null }) => identityPatch(`/api/team-computers/${id}`, { ...to, acknowledgeSharedAccess: true });
export interface GroupDefaultsView { own: UnitDefaults; effective: UnitDefaults }
export const loadDefaults = (id: string) => identityGet<GroupDefaultsView>(`${unit(id)}/defaults`);
export const saveDefaults = (id: string, value: UnitDefaults) => identityPut<GroupDefaultsView>(`${unit(id)}/defaults`, value);

export interface ModelChoice { value: string; label: string }
interface ListedInstance { instanceId: string; displayName?: string; readOnly?: boolean; snapshot: { state: string; authenticated?: boolean }; models?: { options?: { id: string; label?: string }[] } }
/** The models a new bot can be given now; none when the list cannot be read. */
export async function loadModelChoices(): Promise<ModelChoice[]> {
  const result = await identityGet<{ instances?: ListedInstance[] }>("/api/instances");
  return (result.ok ? result.data.instances ?? [] : [])
    .filter((one) => one.snapshot.state === "available" && one.snapshot.authenticated !== false && !one.readOnly)
    .flatMap((one) => (one.models?.options ?? []).map((model) => ({ value: `${one.instanceId}::${model.id}`, label: `${one.displayName || one.instanceId} · ${model.label || model.id}` })));
}
export const createUnit = (draft: UnitDraft) => identityPost<{ unit: { id: string } }>("/api/org/units", draft);
export const changeUnit = (id: string, draft: UnitDraft) => identityPatch(unit(id), draft);
export const archiveUnit = (id: string) => identityDelete(unit(id));
export const setPerson = (id: string, personId: string, role: OrgRole) => identityPut(`${unit(id)}/people/${personId}`, { role });
export const setReach = (reach: OrgReach) => identityPut("/api/org/reach", { reach });
export const setCoordinator = (id: string, botId: string | null) => identityPut(`${unit(id)}/coordinator`, { botId });
export const removePerson = (id: string, personId: string) => identityDelete(`${unit(id)}/people/${personId}`);
/** The company's resources that entering the group brings, to the bot named or to one about to be created. */
export const loadGains = (id: string, botId?: string) => identityGet<{ gains: string[] }>(`${unit(id)}/gains${botId ? `?bot=${encodeURIComponent(botId)}` : ""}`);
/** The same for the bots of a whole group, were it inside `parent`; `hidden` when they also get what this person may not read. */
export const loadGroupGains = (id: string, parent: string) => identityGet<{ gains: string[]; hidden: boolean }>(`${unit(id)}/gains?parent=${encodeURIComponent(parent)}`);
/** `unit`: null takes the bot out of its group. `subgroups` left out keeps what a bot staying in its group has. */
export const setBotUnit = (botId: string, unitId: string | null, subgroups?: boolean) => identityPut(`/api/bots/${botId}/unit`, { unitId, ...(subgroups === undefined ? {} : { subgroups }) });
