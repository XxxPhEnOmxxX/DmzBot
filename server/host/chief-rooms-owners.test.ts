// A department room's Chief of Staff where bots have owners (server mode): the Chief of the one person who owns the room's bots.
import { describe, expect, it } from "vitest";

import type { BotRecord, GroupRecord } from "../store.ts";
import { chiefAbsentFrom } from "./chief-rooms.ts";

const ANA = "p_anaanaanaanaanaanaanaa", BIA = "p_biabiabiabiabiabiabiab";
const bot = (id: string, createdBy?: string, chief = false, section = "Ops") => ({ id, name: id, section, chiefOfStaff: chief, createdBy }) as unknown as BotRecord;
const room = (memberIds: string[]) => ({ memberIds, section: "Ops" }) as unknown as GroupRecord;

describe("a room's Chief where bots have owners", () => {
  const bots = [bot("ana-chief", ANA, true), bot("bia-chief", BIA, true), bot("ana-clerk", ANA), bot("bia-clerk", BIA)];

  it("is the Chief of the one person who owns the room's bots", () => {
    expect(chiefAbsentFrom(room(["ana-clerk"]), bots)).toEqual({ botId: "ana-chief", name: "ana-chief" });
    expect(chiefAbsentFrom(room(["bia-clerk"]), bots)).toEqual({ botId: "bia-chief", name: "bia-chief" });
  });

  it("is nobody where two people's bots share the room", () => {
    expect(chiefAbsentFrom(room(["ana-clerk", "bia-clerk"]), bots)).toBeUndefined();
  });

  it("is never the Chief of someone with no bot in the room", () => {
    expect(chiefAbsentFrom(room(["ana-clerk"]), [bot("bia-chief", BIA, true), bot("ana-clerk", ANA)])).toBeUndefined();
  });

  it("falls back to the department's own Chief, which nobody owns", () => {
    expect(chiefAbsentFrom(room(["ana-clerk"]), [bot("house", undefined, true), bot("ana-clerk", ANA)])).toEqual({ botId: "house", name: "house" });
  });
});
