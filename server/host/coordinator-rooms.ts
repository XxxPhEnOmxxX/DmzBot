// A room follows whoever leads it, its group's coordinator. When that changes, a room the former one led goes to the new
// one; a room that can't be changed then, or that never had them, says so to the person.
import { botOwner } from "../../shared/bot-owner.ts";
import type { GroupDefaultResponder } from "../../shared/wire.ts";
import { teamPowers } from "../team-powers.ts";
import { conversationLanguage, serverLine } from "../server-lines.ts";
import type { BotRecord, GroupRecord, Store } from "../store.ts";
import { commonCoordinator } from "../unit-lead.ts";

export interface CoordinatorRoomsDeps {
  store: Pick<Store, "groups" | "appendMessage">;
  /** Changes the room as the person would, with the same refusals; throws when it may not change now. */
  updateRoom(groupId: string, patch: { memberIds?: string[]; defaultResponder: GroupDefaultResponder }): GroupRecord;
  published(group: GroupRecord): void;
}

const ledBy = (room: Pick<GroupRecord, "defaultResponder">, botId: string): boolean => {
  const lead = room.defaultResponder;
  return lead.kind === "member" ? lead.botId === botId : lead.kind === "auto" && lead.fallbackBotId === botId;
};

/** Whom to add: the coordinator of the group the room's bots share, when that bot is not in the room and no Chief-level
 * bot is (work a member hands out at that level already runs at it). */
export function coordinatorAbsentFrom(room: Pick<GroupRecord, "dm" | "memberIds">, bots: readonly BotRecord[]): { botId: string; name: string } | undefined {
  if (room.dm) return undefined;
  // Where bots have owners: only the coordinator of the one person who owns the room's bots, or nobody's, so no one
  // else's private bot is named.
  const owners = new Set(bots.filter((bot) => room.memberIds.includes(bot.id)).map(botOwner).filter((owner) => owner !== null));
  const [owner] = owners.size === 1 ? owners : [];
  const coordinator = owners.size > 1 ? undefined : commonCoordinator(bots, room.memberIds);
  const lead = coordinator && (!botOwner(coordinator) || botOwner(coordinator) === owner) && !room.memberIds.includes(coordinator.id) ? coordinator : undefined;
  const coordinatorHere = bots.some((bot) => !bot.hidden && room.memberIds.includes(bot.id) && teamPowers(bot));
  return lead && !coordinatorHere ? { botId: lead.id, name: lead.name } : undefined;
}

export function createCoordinatorRooms(deps: CoordinatorRoomsDeps) {
  const { store } = deps;

  function retarget(room: GroupRecord, from: BotRecord, to: BotRecord): GroupRecord | null {
    // A group's room takes its members from the group.
    if (room.defaultKind === "unit" && !room.memberIds.includes(to.id)) return null;
    const lead: GroupDefaultResponder = room.defaultResponder.kind === "auto" ? { kind: "auto", fallbackBotId: to.id } : { kind: "member", botId: to.id };
    try {
      const updated = deps.updateRoom(room.id, { ...(room.defaultKind === "unit" ? {} : { memberIds: [...new Set([...room.memberIds, to.id])] }), defaultResponder: lead });
      store.appendMessage(room.threadId, { role: "bot", kind: "activity",
        tool: { name: `notice: ${serverLine(conversationLanguage(room.threadId), "server.rooms.coordinatorRetargeted", { coordinator: to.name, former: from.name })}`, ok: true } });
      return updated;
    } catch (error) {
      console.warn(`coordinator rooms: ${room.id} stays as it was: ${error instanceof Error ? error.message : String(error)}`);
      return null;
    }
  }

  return {
    /** The new coordinator takes over the rooms the former one led, and leads its group's room when nobody ever chose who answers there. */
    coordinatorChanged(unitId: string, former: BotRecord | undefined, next: BotRecord | undefined): void {
      for (const room of store.groups) {
        if (room.dm) continue;
        let updated = next && former && ledBy(room, former.id) ? retarget(room, former, next) : null;
        const unchosen = !room.responderChosen && room.defaultResponder.kind === "auto";
        if (!updated && next && unchosen && room.defaultKind === "unit" && room.unitId === unitId && room.memberIds.includes(next.id)) {
          updated = deps.updateRoom(room.id, { defaultResponder: { kind: "member", botId: next.id } });
        }
        deps.published(updated ?? room);
      }
    },
    /** `changed`: the bots whose role changed. Who is missing from each room is read again. */
    moved(changed: readonly BotRecord[]): void {
      if (!changed.length) return;
      for (const room of store.groups) if (!room.dm) deps.published(room);
    },
  };
}

export type CoordinatorRooms = ReturnType<typeof createCoordinatorRooms>;
