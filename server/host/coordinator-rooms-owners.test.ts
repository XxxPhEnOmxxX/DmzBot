// Whom a room is offered where bots have owners (server mode): the coordinator of the one person who owns the room's bots.
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import type { BotRecord, GroupRecord } from "../store.ts";
import { configureUnitAccess } from "../unit-access.ts";
import { coordinatorAbsentFrom } from "./coordinator-rooms.ts";

const ANA = "p_anaanaanaanaanaanaanaa", BIA = "p_biabiabiabiabiabiabiab";
const bot = (id: string, createdBy?: string) => ({ id, name: id, unitId: "ops", createdBy }) as unknown as BotRecord;
const room = (memberIds: string[]) => ({ memberIds }) as unknown as GroupRecord;

describe("a room's coordinator where bots have owners", () => {
  let lead = "lead";
  beforeAll(() => configureUnitAccess({
    read: () => ({ units: new Map([["ops", { parentId: null, defaultLevel: "chat" as const, archived: false, name: "g" }]]), people: new Map(), coordinators: new Map([["ops", lead]]) }),
    active: () => new Set(),
  }));
  afterAll(() => configureUnitAccess(null));
  const clerks = [bot("ana-clerk", ANA), bot("bia-clerk", BIA)];

  it("is offered to the one person who owns both it and the room's bots", () => {
    lead = "lead";
    expect(coordinatorAbsentFrom(room(["ana-clerk"]), [bot("lead", ANA), ...clerks])).toEqual({ botId: "lead", name: "lead" });
  });

  it("is nobody where two people's bots share the room, or where it is someone else's", () => {
    expect(coordinatorAbsentFrom(room(["ana-clerk", "bia-clerk"]), [bot("lead", ANA), ...clerks])).toBeUndefined();
    expect(coordinatorAbsentFrom(room(["ana-clerk"]), [bot("lead", BIA), ...clerks])).toBeUndefined();
  });

  it("is offered where nobody owns it", () => {
    expect(coordinatorAbsentFrom(room(["ana-clerk"]), [bot("lead"), ...clerks])).toEqual({ botId: "lead", name: "lead" });
  });
});
