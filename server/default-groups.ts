// The all-team default group, "Everyone". A group's own room is unit-rooms.ts.
import { departmentSectionKey } from "../shared/departments.ts";
import { audienceOf } from "./department-access.ts";
import type { BotRecord, GroupRecord, Store } from "./store.ts";
import { coordinatesGroup } from "./unit-access.ts";

export interface DefaultGroupsDeps {
  store: Store;
  /** Optional hook called after creating/updating a group (e.g. to broadcast or update audiences). */
  afterChange?: (group: GroupRecord, created: boolean) => void;
  /** Checks whether a group with `memberIds` has an audience conflict; returns null when allowed. */
  roomAudienceConflict: (memberIds: string[]) => string | null;
}

/** Whether the person asking may have this room: the one already there, or one of these bots. Asked before anything is
 * made or changed. */
export type RoomAdmission = (memberIds: readonly string[], existing?: GroupRecord) => boolean;

const eligibleTeamBots = (store: Store): BotRecord[] =>
  store.bots.filter((bot) => !bot.hidden && !bot.defaultBot);

export function defaultResponderFor(bots: readonly BotRecord[]): GroupRecord["defaultResponder"] {
  const chief = bots.find((b) => b.chiefOfStaff);
  if (chief) return { kind: "member", botId: chief.id };
  return { kind: "auto" };
}

export function uniqueRoomName(store: Pick<Store, "groups">, preferred: string): string {
  const existing = new Set(store.groups.filter((g) => !g.dm).map((g) => g.name.trim().toLowerCase()));
  if (!existing.has(preferred.trim().toLowerCase())) return preferred;
  const withSuffix = `${preferred} Group`;
  if (!existing.has(withSuffix.trim().toLowerCase())) return withSuffix;
  let i = 2;
  while (existing.has(`${preferred} ${i}`.trim().toLowerCase())) i += 1;
  return `${preferred} ${i}`;
}

/** The bots everyone on the team can see, the only ones "Everyone" seats: a room is seen only by people who see every
 * bot in it, so one restricted bot would narrow it. Past 8, each department's Chiefs, else its coordinators, else its
 * first two. */
export function teamWideBots(store: Store): BotRecord[] {
  const open = eligibleTeamBots(store).filter((bot) => audienceOf(bot) === "everyone");
  if (open.length <= 8) return open;
  const bySection = new Map<string, BotRecord[]>();
  for (const bot of open) bySection.set(departmentSectionKey(bot.section), [...(bySection.get(departmentSectionKey(bot.section)) ?? []), bot]);
  return [...bySection.values()].flatMap((list) => {
    const chiefs = list.filter((bot) => bot.chiefOfStaff);
    const leads = chiefs.length > 0 ? chiefs : list.filter(coordinatesGroup);
    return leads.length > 0 ? leads : list.slice(0, 2);
  });
}

function narrowedEarlier(store: Store, group: GroupRecord): boolean {
  if (group.audienceFloor !== undefined && group.audienceFloor !== "everyone") return true;
  const bots = group.memberIds.map((id) => store.bot(id)).filter((bot): bot is BotRecord => Boolean(bot));
  return Boolean(group.crossDepartment) && bots.length > 0 && !bots.some((bot) => audienceOf(bot) === "everyone");
}

/** Ensures the Organization's all-team default group ("Everyone") exists and stays everyone's: it seats only bots everyone
 * can see, none when there are none (a room for people alone), and never keeps a narrower audience.
 * Security invariant: a group an older server narrowed (an audience floor) is never widened, since its threads were
 * written for that narrower audience; it stays as it is under another name and a new "Everyone" takes its place. */
export function ensureTeamDefaultGroup(
  deps: DefaultGroupsDeps,
): { group: GroupRecord; created: boolean } | { error: string; status: number } {
  const seated = teamWideBots(deps.store);
  const memberIds = seated.map((bot) => bot.id);
  let existing = deps.store.groups.find((g) => !g.dm && g.defaultKind === "team");

  if (existing && narrowedEarlier(deps.store, existing)) {
    const retired = deps.store.patchGroup(existing.id, { defaultKind: undefined, name: uniqueRoomName(deps.store, `${existing.name} (earlier)`) });
    if (retired) deps.afterChange?.(retired, false);
    existing = undefined;
  }

  if (existing) {
    const kept = existing.memberIds.filter((id) => {
      const bot = deps.store.bot(id);
      return Boolean(bot && !bot.hidden && !bot.defaultBot && audienceOf(bot) === "everyone");
    });
    const desired = [...new Set([...memberIds, ...kept])];
    const current = existing;
    const unchanged = desired.length === current.memberIds.length && desired.every((id, idx) => current.memberIds[idx] === id)
      && !current.crossDepartment;
    if (!unchanged) {
      const responder = current.defaultResponder.kind === "member" && !desired.includes(current.defaultResponder.botId)
        ? defaultResponderFor(desired.map((id) => deps.store.bot(id)).filter((bot): bot is BotRecord => Boolean(bot))) : current.defaultResponder;
      const updated = deps.store.patchGroup(current.id, { memberIds: desired, crossDepartment: false, defaultResponder: responder });
      if (updated) {
        deps.afterChange?.(updated, false);
        return { group: updated, created: false };
      }
    }
    return { group: existing, created: false };
  }

  const group = deps.store.createGroup(
    uniqueRoomName(deps.store, "Everyone"),
    memberIds,
    false,
    undefined,
    {
      completed: true,
      defaultKind: "team",
      defaultResponder: memberIds.length ? defaultResponderFor(seated) : { kind: "mentions" },
      bulletin: "Default all-team coordination group. Use threads here to coordinate across departments and keep everyone aligned.",
    },
  );
  const fresh = deps.store.group(group.id) ?? group;
  deps.afterChange?.(fresh, true);
  return { group: fresh, created: true };
}

/** Keeps an already-created "Everyone" seating the bots everyone sees. Does NOT create it. */
export function syncExistingDefaultGroups(deps: DefaultGroupsDeps): void {
  if (deps.store.groups.some((g) => !g.dm && g.defaultKind === "team")) ensureTeamDefaultGroup(deps);
}
