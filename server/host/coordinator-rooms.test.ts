import { afterEach, describe, expect, it } from "vitest";

import type { GroupDefaultResponder } from "../../shared/wire.ts";
import type { BotRecord, GroupRecord } from "../store.ts";
import { configureUnitAccess } from "../unit-access.ts";
import { coordinatorAbsentFrom, createCoordinatorRooms, type CoordinatorRoomsDeps } from "./coordinator-rooms.ts";

const room = (id: string, memberIds: string[], defaultResponder: GroupDefaultResponder, extra: Partial<GroupRecord> = {}) =>
  ({ id, threadId: `${id}-thread`, section: "Ops", memberIds, defaultResponder, ...extra }) as unknown as GroupRecord;

function world(groups: GroupRecord[], refuse: ReadonlySet<string> = new Set()) {
  const lines: Array<{ threadId: string; name: string | undefined }> = [];
  const published: string[] = [];
  const updates: Array<{ id: string; patch: Parameters<CoordinatorRoomsDeps["updateRoom"]>[1] }> = [];
  const deps: CoordinatorRoomsDeps = {
    store: { groups, appendMessage: ((threadId: string, message: { tool?: { name?: string } }) => { lines.push({ threadId, name: message.tool?.name }); }) as never },
    updateRoom: (id, patch) => {
      if (refuse.has(id)) throw new Error("this channel is working or waiting on you");
      updates.push({ id, patch });
      const group = groups.find((one) => one.id === id)!;
      Object.assign(group, patch);
      return group;
    },
    published: (group) => { published.push(group.id); },
  };
  return { rooms: createCoordinatorRooms(deps), lines, published, updates };
}

describe("a change of who leads", () => {
  it("reads again who is missing from every room, and nothing when no bot changed", () => {
    const led = room("led", ["old"], { kind: "member", botId: "old" });
    const dm = room("dm", ["old"], { kind: "member", botId: "old" }, { dm: true });
    const w = world([led, dm]);
    w.rooms.moved([]);
    expect(w.published).toEqual([]);
    w.rooms.moved([{ id: "old" } as never]);
    expect([w.published, w.updates, w.lines]).toEqual([["led"], [], []]);
  });
});

describe("rooms follow their group's coordinator", () => {
  const member = (id: string, unitId?: string, more: object = {}) => ({ id, name: id.toUpperCase(), unitId, ...more }) as unknown as BotRecord;
  const old = member("old", "sales"), lead = member("new", "sales");

  it("hands over the rooms the former coordinator led, with a line, and leads the group's own room", () => {
    const common = room("common", ["old", "mira"], { kind: "member", botId: "old" });
    const own = room("own", ["old", "new"], { kind: "auto" }, { defaultKind: "unit", unitId: "sales" });
    const chosen = room("chosen", ["new", "mira"], { kind: "member", botId: "mira" }, { defaultKind: "unit", unitId: "sales" });
    const other = room("other", ["new"], { kind: "auto" }, { defaultKind: "unit", unitId: "ops" });
    const w = world([common, own, chosen, other]);
    w.rooms.coordinatorChanged("sales", old, lead);
    expect(common).toMatchObject({ memberIds: ["old", "mira", "new"], defaultResponder: { kind: "member", botId: "new" } });
    expect(own.defaultResponder).toEqual({ kind: "member", botId: "new" });
    expect([chosen.defaultResponder, other.defaultResponder]).toEqual([{ kind: "member", botId: "mira" }, { kind: "auto" }]);
    expect(w.lines).toEqual([{ threadId: "common-thread", name: "notice: NEW coordinates the group now, so it leads this room in place of OLD." }]);
  });

  it("leaves a group's room on automatic when somebody chose it", () => {
    const picked = room("picked", ["old", "new"], { kind: "auto" }, { defaultKind: "unit", unitId: "sales", responderChosen: true });
    const w = world([picked]);
    w.rooms.coordinatorChanged("sales", undefined, lead);
    expect(picked.defaultResponder).toEqual({ kind: "auto" });
  });

  it("skips a room that may not change now, and still publishes it so its line shows", () => {
    const busy = room("busy", ["old"], { kind: "member", botId: "old" });
    const w = world([busy], new Set(["busy"]));
    w.rooms.coordinatorChanged("sales", old, lead);
    expect([busy.defaultResponder, w.lines, w.published]).toEqual([{ kind: "member", botId: "old" }, [], ["busy"]]);
  });

  it("leaves a one-to-one channel and a room the former one did not lead alone", () => {
    const dm = room("dm", ["old"], { kind: "member", botId: "old" }, { dm: true });
    const other = room("other", ["old", "mira"], { kind: "member", botId: "mira" });
    const w = world([dm, other]);
    w.rooms.coordinatorChanged("sales", old, lead);
    expect([w.updates, w.lines, w.published]).toEqual([[], [], ["other"]]);
  });

  it("never changes who is in another group's room", () => {
    const theirs = room("theirs", ["old"], { kind: "member", botId: "old" }, { defaultKind: "unit", unitId: "ops" });
    const w = world([theirs]);
    w.rooms.coordinatorChanged("sales", old, lead);
    expect(w.updates).toEqual([]);
  });

  describe("and the line about who is missing", () => {
    afterEach(() => configureUnitAccess(null));
    const node = (parentId: string | null) => ({ parentId, defaultLevel: "chat" as const, archived: false, name: "g" });
    const structure = () => configureUnitAccess({
      read: () => ({ units: new Map([["company", node(null)], ["sales", node("company")], ["field", node("sales")], ["ops", node("company")], ["apart", node(null)]]), people: new Map(), coordinators: new Map([["sales", "boss"], ["company", "head"]]) }),
      active: () => new Set(),
    });
    const bots = [member("boss", "sales"), member("head", "company"), member("a", "sales"), member("b", "field"), member("c", "ops"), member("d", "apart"), member("loose")];
    const absent = (members: string[]) => coordinatorAbsentFrom(room("r", members, { kind: "mentions" }, {}), bots);

    it("names the coordinator of the nearest group all the room's bots are under", () => {
      structure();
      expect(absent(["a", "b"])).toEqual({ botId: "boss", name: "BOSS" });
      expect(absent(["b", "c"])).toEqual({ botId: "head", name: "HEAD" });
      expect(absent(["a", "boss"])).toBeUndefined();
    });

    it("says nothing of a room on its own, hidden coordinators, or a room with a DmzBot's level in it", () => {
      structure();
      expect(coordinatorAbsentFrom(room("r", ["a"], { kind: "mentions" }, { dm: true }), bots)).toBeUndefined();
      expect(coordinatorAbsentFrom(room("r", ["a"], { kind: "mentions" }), bots.map((one) => ({ ...one, hidden: one.id === "boss" })))).toBeUndefined();
    });

    it("names nobody when a bot has no group or sits in another tree", () => {
      structure();
      expect([absent(["a", "loose"]), absent(["a", "d"])]).toEqual([undefined, undefined]);
    });
  });
});
