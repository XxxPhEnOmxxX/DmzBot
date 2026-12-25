// A group's room (ADR 0014, item 3.1; 2026-12-13-11 F5b): born when first opened, kept by the server with the group's own
// bots (Q853), read by the group's people of the moment.
// Security invariant: who reads it is written as the room's audience floor, so every door that asks for a room (streams,
// search, notifications, room memory) asks this too. It is the one floor the server may widen, and only to the group's
// own people: a permission alone is not among them (ADR 0011).
import { MAX_VISIBILITY_PEOPLE, audienceEquals, type BotVisibility } from "./bot-visibility.ts";
import { defaultResponderFor, uniqueRoomName, type RoomAdmission } from "./default-groups.ts";
import type { GroupRecord, Store } from "./store.ts";
import { unitReaders, unitStructure } from "./unit-access.ts";

export interface UnitRoomsDeps {
  store(): Pick<Store, "bots" | "groups" | "createGroup" | "patchGroup">;
  units(): ReadonlyMap<string, { name: string; archived: boolean }>;
}

type Opened = { group: GroupRecord; created: boolean } | { error: string; status: number };

const NO_SUCH_GROUP = { error: "No such group", status: 404 };

/** Refused on a group's room: the group says who is in it, what it is called and who reads it. */
export function assertUnitRoomPatch(room: Pick<GroupRecord, "defaultKind">, body: Record<string, unknown>): void {
  if (room.defaultKind !== "unit" || [body.memberIds, body.name, body.resetAudience].every((value) => value === undefined)) return;
  throw Object.assign(new Error("this room follows its group: change the group instead"), { status: 409 });
}

export function createUnitRooms(deps: UnitRoomsDeps) {
  const botsOf = (unitId: string) => deps.store().bots.filter((bot) => bot.unitId === unitId && !bot.hidden && !bot.defaultBot);
  // An audience naming nobody, or too many to name, is read by no member.
  const floorOf = (unitId: string): BotVisibility => {
    const people = unitReaders(unitId);
    return people.length && people.length <= MAX_VISIBILITY_PEOPLE ? { people } : "admins";
  };
  const nameOf = (name: string, except?: string) => {
    const store = deps.store();
    return uniqueRoomName({ groups: store.groups.filter((group) => group.id !== except) }, name);
  };

  /** Brings one room to what its group is now; true when anything changed. */
  function settle(room: GroupRecord): boolean {
    const unitId = room.unitId!, unit = deps.units().get(unitId);
    const bots = botsOf(unitId).map((bot) => bot.id);
    const memberIds = [...room.memberIds.filter((id) => bots.includes(id)), ...bots.filter((id) => !room.memberIds.includes(id))];
    const floor = floorOf(unitId);
    const name = unit && !unit.archived ? nameOf(unit.name, room.id) : room.name;
    if (name === room.name && audienceEquals(floor, room.audienceFloor)
      && memberIds.length === room.memberIds.length && memberIds.every((id, at) => room.memberIds[at] === id)) return false;
    const gone = room.defaultResponder?.kind === "member" && !memberIds.includes(room.defaultResponder.botId);
    deps.store().patchGroup(room.id, { name, memberIds, audienceFloor: floor, ...(gone ? { defaultResponder: { kind: "auto" }, responderChosen: undefined } : {}) });
    return true;
  }

  const roomOf = (unitId: string) => deps.store().groups.find((group) => !group.dm && group.defaultKind === "unit" && group.unitId === unitId);

  return {
    open(unitId: string, admits: RoomAdmission = () => true): Opened {
      const unit = deps.units().get(unitId);
      if (!unit || unit.archived) return NO_SUCH_GROUP;
      const bots = botsOf(unitId), existing = roomOf(unitId);
      if (!bots.length) return { error: `Add at least one bot to ${unit.name} before opening its room`, status: 400 };
      const memberIds = bots.map((bot) => bot.id);
      if (!admits(memberIds, existing)) return NO_SUCH_GROUP;
      if (unitReaders(unitId).length > MAX_VISIBILITY_PEOPLE) return { error: `A room is read by at most ${MAX_VISIBILITY_PEOPLE} people`, status: 409 };
      if (existing) {
        settle(existing);
        return { group: roomOf(unitId)!, created: false };
      }
      const lead = unitStructure()?.coordinators?.get(unitId);
      const made = deps.store().createGroup(nameOf(unit.name), memberIds, false, undefined, {
        completed: true, defaultKind: "unit", unitId,
        defaultResponder: bots.some((bot) => bot.id === lead) ? { kind: "member", botId: lead! } : defaultResponderFor(bots),
      });
      deps.store().patchGroup(made.id, { audienceFloor: floorOf(unitId) });
      return { group: roomOf(unitId)!, created: true };
    },
    sync(): boolean {
      let changed = false;
      for (const room of deps.store().groups.filter((group) => group.defaultKind === "unit" && group.unitId)) {
        changed = settle(room) || changed;
      }
      return changed;
    },
  };
}
