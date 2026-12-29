import { describe, expect, it } from "vitest";

import { CONNECTION_IDS, type ConnectionId } from "../../shared/connections.ts";
import type { BotRecord } from "../store.ts";
import { connectAllowed, mayConnect, type Connecting } from "./may-connect.ts";

const bot = (over: Partial<BotRecord> = {}) => ({ id: "till", name: "Till", createdBy: "person:owner", ...over }) as BotRecord;
const who = (over: Partial<Connecting> & { permissions?: string[] } = {}): Connecting => {
  const { permissions = [], ...rest } = over;
  return { person: "person:other", holds: (permission) => permissions.includes(permission), edits: false, responds: false, ...rest };
};
const owner = who({ person: "person:owner", edits: true }), editor = who({ edits: true }), responsible = who({ edits: true, responds: true });
const everyBot = who({ permissions: ["bots.manage"], edits: true });
const none = () => [];

/** What each may connect, of one capability, the browser and a computer. */
const row = (one: Connecting) => (["images", "browser", "computer"] as const).map((item) => mayConnect(one, bot(), item, none).ok);

describe("who may connect what", () => {
  it.each([
    ["the owner", owner, [true, true, false]],
    ["the owner who may trust bots", who({ ...owner, holds: (one) => one === "bots.trust" }), [true, true, false]],
    ["the owner who answers for its group too and may trust bots", who({ ...owner, responds: true, holds: (one) => one === "bots.trust" }), [true, true, true]],
    ["an editor", editor, [true, false, false]],
    ["who answers for the bot's group", responsible, [true, true, false]],
    ["who answers for its group and may trust bots", who({ ...responsible, holds: (one) => one === "bots.trust" }), [true, true, true]],
    ["who manages bots", everyBot, [true, true, false]],
    ["who manages and may trust bots", who({ permissions: ["bots.manage", "bots.trust"] }), [true, true, true]],
    ["who only may trust bots", who({ permissions: ["bots.trust"] }), [false, false, false]],
    ["who only manages connections", who({ permissions: ["connectors.manage"] }), [false, false, false]],
    ["who only talks to it", who(), [false, false, false]],
    ["nobody", who({ person: null }), [false, false, false]],
  ])("%s", (_name, one, expected) => { expect(row(one)).toEqual(expected); });

  it("treats every capability of the catalog alike", () => {
    for (const item of CONNECTION_IDS.filter((id): id is Exclude<ConnectionId, "browser" | "computer"> => id !== "browser" && id !== "computer")) {
      expect([mayConnect(owner, bot(), item, none).ok, mayConnect(who(), bot(), item, none).ok], item).toEqual([true, false]);
    }
  });

  it("says why not and who may", () => {
    expect(mayConnect(who(), bot(), "images", none)).toEqual({ ok: false, because: "edits", who: "manages-bot" });
    expect(mayConnect(editor, bot(), "browser", none)).toEqual({ ok: false, because: "browser", who: "manages-bot" });
    expect(mayConnect(owner, bot(), "computer", none)).toEqual({ ok: false, because: "computer", who: "bots.trust" });
  });
});

describe("what who manages the bot closed", () => {
  const closed = bot({ managerLimits: { toolsOff: ["images"], browser: false } });
  const byManager = { ok: false, because: "manager-limit", who: "manages-bot" };

  it("is not the owner's nor an editor's to connect", () => {
    expect([mayConnect(owner, closed, "images", none), mayConnect(owner, closed, "browser", none), mayConnect(editor, closed, "images", none)]).toEqual([byManager, byManager, byManager]);
    expect(mayConnect(owner, closed, "pages", none)).toEqual({ ok: true });
  });

  it("counts the profile they chose, but for what they left on in it", () => {
    const profiled = bot({ managerLimits: { capabilityProfile: "support", toolsOn: ["pages"] } as BotRecord["managerLimits"] });
    const off = (one: Pick<BotRecord, "capabilityProfile">) => (one.capabilityProfile ? ["images", "pages"] as const : []);
    expect([mayConnect(owner, profiled, "images", off), mayConnect(owner, profiled, "pages", off)]).toEqual([byManager, { ok: true }]);
  });

  it("is theirs to open again", () => {
    expect([mayConnect(responsible, closed, "images", none), mayConnect(everyBot, closed, "browser", none)]).toEqual([{ ok: true }, { ok: true }]);
  });

  it("holds an owner who answers for the bot's group too: being the owner comes first", () => {
    expect(mayConnect(who({ ...owner, responds: true }), closed, "images", none)).toEqual(byManager);
  });
});

describe("a whole list at once", () => {
  it("connects what they may, in one order, and says why not the rest", () => {
    const closed = bot({ managerLimits: { toolsOff: ["pages"] } });
    expect(connectAllowed(owner, closed, ["computer", "browser", "pages", "images"], none)).toEqual({
      connected: ["images", "browser"], missing: [{ item: "computer", because: "computer", who: "bots.trust" }, { item: "pages", because: "manager-limit", who: "manages-bot" }],
    });
  });
});
