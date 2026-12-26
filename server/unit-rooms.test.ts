import { afterAll, beforeEach, describe, expect, it } from "vitest";

import { roomFeeds, VisibleSet, type Viewer } from "./bot-visibility.ts";
import { personKeyOf } from "./person-key.ts";
import type { BotRecord, GroupRecord } from "./store.ts";
import { configureUnitAccess, unitPeople, unitReaders } from "./unit-access.ts";
import { assertUnitRoomPatch, createUnitRooms } from "./unit-rooms.ts";

type Role = "member" | "responsible";
type Node = { name: string; parentId: string | null; defaultLevel: "chat"; archived: boolean };

let units: Map<string, Node>;
let people: Map<string, Map<string, Role>>;
let bots: BotRecord[];
let groups: GroupRecord[];

const node = (name: string, parentId: string | null = null): Node => ({ name, parentId, defaultLevel: "chat", archived: false });
const bot = (id: string, unitId?: string, over: Partial<BotRecord> = {}) => ({ id, name: id, unitId, visibility: { people: [] }, ...over }) as unknown as BotRecord;
const key = (id: string) => personKeyOf(id);

const store = {
  get bots() { return bots; },
  get groups() { return groups; },
  createGroup(name: string, memberIds: string[], _dm?: boolean, section?: string, setup: Partial<GroupRecord> = {}) {
    const group = { id: `g${groups.length + 1}`, threadId: `t${groups.length + 1}`, name, memberIds, section, defaultKind: setup.defaultKind, unitId: setup.unitId, defaultResponder: setup.defaultResponder } as GroupRecord;
    groups.push(group);
    return group;
  },
  patchGroup(id: string, patch: Partial<GroupRecord>) {
    const at = groups.findIndex((group) => group.id === id);
    groups[at] = { ...groups[at]!, ...patch };
    return groups[at]!;
  },
};

/** What a signed-in person reads of the room, as the server builds it: their bots from each bot's group. */
function reads(id: string, roomId: string) {
  const viewer: Viewer = { kind: "member", person: key(id) };
  const seen = bots.map((each) => ({ ...each, visibility: { people: [...unitPeople(each).keys()] } }));
  return new VisibleSet(seen, groups, viewer).group(roomId);
}

const rooms = () => createUnitRooms({ store: () => store, units: () => units });

beforeEach(() => {
  units = new Map([["north", node("North")], ["store", node("Store", "north")], ["shelf", node("Shelf", "store")]]);
  people = new Map([
    ["north", new Map<string, Role>([["rita", "responsible"], ["nico", "member"]])],
    ["store", new Map<string, Role>([["mara", "member"]])],
    ["shelf", new Map<string, Role>([["sam", "member"]])],
  ]);
  bots = [bot("desk", "store"), bot("stock", "store"), bot("deep", "shelf"), bot("loose"), bot("gone", "store", { hidden: true })];
  groups = [];
  const active = new Set(["rita", "nico", "mara", "sam", "olga"]);
  // A new object each time: unit-access keeps its answer while the structure is the same object.
  configureUnitAccess({ read: () => ({ units, people }), active: () => active });
});
afterAll(() => configureUnitAccess(null));

describe("a group's room", () => {
  it("is led from its birth by the group's coordinator", () => {
    configureUnitAccess({ read: () => ({ units, people, coordinators: new Map([["store", "stock"]]) }), active: () => new Set() });
    expect(rooms().open("store")).toMatchObject({ created: true });
    expect(groups[0]!.defaultResponder).toEqual({ kind: "member", botId: "stock" });
  });

  it("is born when opened, with the group's own bots only, and is the same one after", () => {
    const first = rooms().open("store");
    expect(first).toMatchObject({ created: true, group: { name: "Store", defaultKind: "unit", unitId: "store", memberIds: ["desk", "stock"] } });
    expect(rooms().open("store")).toMatchObject({ created: false, group: { id: "g1" } });
    expect(groups).toHaveLength(1);
  });

  it("does not exist for a group with no bot, or for one that is not there", () => {
    expect(rooms().open("north")).toMatchObject({ status: 400 });
    expect(rooms().open("nowhere")).toMatchObject({ status: 404 });
    expect(groups).toEqual([]);
  });

  it("asks before making or changing anything", () => {
    expect(rooms().open("store", () => false)).toMatchObject({ status: 404 });
    expect(groups).toEqual([]);
  });

  it("is read by the group's people and by who answers for it from above, by nobody else", () => {
    rooms().open("store");
    expect(unitReaders("store").sort()).toEqual([key("mara"), key("rita")].sort());
    expect(["mara", "rita", "nico", "sam", "olga"].filter((who) => reads(who, "g1"))).toEqual(["mara", "rita"]);
  });

  it("stops being read the moment a person leaves the group, and never widens to who the bot was shared with", () => {
    bots = bots.map((each) => ({ ...each, visibility: { people: [key("olga")] } }));
    const made = rooms();
    made.open("store");
    expect(roomFeeds([groups[0]!.audienceFloor], { people: [key("olga")] })).toBe(false);
    people = new Map([...people, ["store", new Map()]]);
    configureUnitAccess({ read: () => ({ units, people }), active: () => new Set(["rita", "mara"]) });
    expect(made.sync()).toBe(true);
    expect(reads("mara", "g1")).toBe(false);
    expect(reads("rita", "g1")).toBe(true);
    expect(made.sync()).toBe(false);
  });

  it("follows its group's bots and name", () => {
    const made = rooms();
    made.open("store");
    made.open("shelf");
    bots = bots.map((each) => (each.id === "desk" ? { ...each, unitId: "shelf" } : each));
    units = new Map([...units, ["store", node("Shop", "north")]]);
    expect(made.sync()).toBe(true);
    expect(groups.map((group) => [group.name, group.memberIds])).toEqual([["Shop", ["stock"]], ["Shelf", ["deep", "desk"]]]);
  });

  it("is read by nobody once its group is archived", () => {
    const made = rooms();
    made.open("store");
    units = new Map([...units, ["store", { ...node("Store", "north"), archived: true }]]);
    made.sync();
    expect(groups[0]!.audienceFloor).toBe("admins");
    expect(reads("rita", "g1")).toBe(false);
  });

  it("refuses a hand on who is in it, its name or its audience", () => {
    const room = { defaultKind: "unit" } as GroupRecord;
    for (const body of [{ memberIds: [] }, { name: "x" }, { resetAudience: true }]) expect(() => assertUnitRoomPatch(room, body)).toThrowError(/group/);
    expect(() => assertUnitRoomPatch(room, { bulletin: "x", unread: false })).not.toThrow();
    expect(() => assertUnitRoomPatch({} as GroupRecord, { name: "x" })).not.toThrow();
  });
});
