// A room follows whoever leads it: its department's Chief of Staff or its group's coordinator. When that changes, a room the
// former one led goes to the new one; a room that can't be changed then, or that never had them, says so to the person.
import { botOwner } from "../../shared/bot-owner.ts";
import type { GroupDefaultResponder } from "../../shared/wire.ts";
import { chiefLevel } from "../chief-level.ts";
import { conversationLanguage, serverLine } from "../server-lines.ts";
import type { BotRecord, GroupRecord, Store } from "../store.ts";
import { unitStructure } from "../unit-access.ts";

export interface ChiefRoomsDeps {
  store: Pick<Store, "groups" | "appendMessage">;
  /** Changes the room as the person would, with the same refusals; throws when it may not change now. */
  updateRoom(groupId: string, patch: { memberIds?: string[]; defaultResponder: GroupDefaultResponder }): GroupRecord;
  published(group: GroupRecord): void;
}

const ledBy = (room: Pick<GroupRecord, "defaultResponder">, botId: string): boolean => {
  const lead = room.defaultResponder;
  return lead.kind === "member" ? lead.botId === botId : lead.kind === "auto" && lead.fallbackBotId === botId;
};

/** Whom to add: the department's Chief, else the coordinator of the group the room's bots share, when that bot is not in the
 * room and no Chief-level bot is (work a member hands out at that level already runs at it). */
/** The coordinator of the nearest group all of the room's bots are under; none when one has no group or sits elsewhere. */
function commonCoordinator(memberIds: readonly string[], bots: readonly BotRecord[]): BotRecord | undefined {
  const structure = unitStructure();
  const lineOf = (unitId: string | undefined) => {
    const line: string[] = [];
    for (let at = unitId; at && structure?.units.has(at) && !line.includes(at); at = structure.units.get(at)!.parentId ?? undefined) line.push(at);
    return line;
  };
  const [first, ...others] = bots.filter((bot) => !bot.hidden && memberIds.includes(bot.id)).map((bot) => lineOf(bot.unitId));
  const nearest = first?.find((unitId) => others.every((line) => line.includes(unitId)));
  const lead = nearest ? structure?.coordinators?.get(nearest) : undefined;
  return bots.find((bot) => bot.id === lead && !bot.hidden);
}

export function chiefAbsentFrom(room: Pick<GroupRecord, "dm" | "section" | "memberIds">, bots: readonly BotRecord[]): { botId: string; name: string } | undefined {
  if (room.dm) return undefined;
  // Where bots have owners: the Chief of the one person who owns the room's bots, so no one else's private bot is named.
  const owners = new Set(bots.filter((bot) => room.memberIds.includes(bot.id)).map(botOwner).filter((owner) => owner !== null));
  const [owner] = owners.size === 1 ? owners : [];
  const here = bots.filter((bot) => bot.chiefOfStaff && !bot.hidden && (bot.section?.trim() || "") === (room.section?.trim() || ""));
  const coordinator = owners.size > 1 ? undefined : commonCoordinator(room.memberIds, bots);
  const chief = here.find((bot) => owner && botOwner(bot) === owner) ?? here.find((bot) => !botOwner(bot))
    ?? (coordinator && (!botOwner(coordinator) || botOwner(coordinator) === owner) && !room.memberIds.includes(coordinator.id) ? coordinator : undefined);
  const chiefHere = bots.some((bot) => !bot.hidden && room.memberIds.includes(bot.id) && chiefLevel(bot));
  return chief && !chiefHere ? { botId: chief.id, name: chief.name } : undefined;
}

export function createChiefRooms(deps: ChiefRoomsDeps) {
  const { store } = deps;

  const lines = { chief: "server.rooms.chiefRetargeted", coordinator: "server.rooms.coordinatorRetargeted" } as const;

  function retarget(room: GroupRecord, from: BotRecord, to: BotRecord, as: keyof typeof lines = "chief"): GroupRecord | null {
    // A group's room takes its members from the group.
    if (room.defaultKind === "unit" && !room.memberIds.includes(to.id)) return null;
    const lead: GroupDefaultResponder = room.defaultResponder.kind === "auto" ? { kind: "auto", fallbackBotId: to.id } : { kind: "member", botId: to.id };
    try {
      const updated = deps.updateRoom(room.id, { ...(room.defaultKind === "unit" ? {} : { memberIds: [...new Set([...room.memberIds, to.id])] }), defaultResponder: lead });
      store.appendMessage(room.threadId, { role: "bot", kind: "activity",
        tool: { name: `notice: ${serverLine(conversationLanguage(room.threadId), lines[as], { [as]: to.name, former: from.name })}`, ok: true } });
      return updated;
    } catch (error) {
      console.warn(`chief rooms: ${room.id} stays as it was: ${error instanceof Error ? error.message : String(error)}`);
      return null;
    }
  }

  return {
    /** The new coordinator takes over the rooms the former one led, and leads its group's room when nobody ever chose who answers there. */
    coordinatorChanged(unitId: string, former: BotRecord | undefined, next: BotRecord | undefined): void {
      for (const room of store.groups) {
        if (room.dm) continue;
        let updated = next && former && ledBy(room, former.id) ? retarget(room, former, next, "coordinator") : null;
        const unchosen = !room.responderChosen && room.defaultResponder.kind === "auto";
        if (!updated && next && unchosen && room.defaultKind === "unit" && room.unitId === unitId && room.memberIds.includes(next.id)) {
          updated = deps.updateRoom(room.id, { defaultResponder: { kind: "member", botId: next.id } });
        }
        deps.published(updated ?? room);
      }
    },
    /** `changed`: the bots setChiefOfStaff changed. The new Chief takes over the rooms the old one led, and every room's
     * "no Chief here" line is read again. */
    moved(changed: readonly BotRecord[]): void {
      const to = changed.find((bot) => bot.chiefOfStaff);
      const formers = changed.filter((bot) => !bot.chiefOfStaff);
      if (!changed.length) return;
      for (const room of store.groups) {
        if (room.dm) continue;
        const from = to ? formers.find((bot) => ledBy(room, bot.id)) : undefined;
        deps.published((from && to && retarget(room, from, to)) || room);
      }
    },
  };
}

export type ChiefRooms = ReturnType<typeof createChiefRooms>;
