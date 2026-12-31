import { describe, expect, it } from "vitest";

import { CONNECTION_IDS, connectionsOf, isConnectableSkill } from "../shared/connections.ts";
import { capabilitiesOff } from "./tool-groups.ts";
import { hasBrowser, hasComputer, readBy, withConnections } from "./connections.ts";
import type { BotRecord } from "./store.ts";
import { withEverything, withOnly } from "./testing/bot-with-everything.ts";

const bot = { id: "bot", name: "Bot" } as BotRecord;
/** The connections that are capabilities: the ones a limit of the bot turns off. */
const CAPABILITIES_CONNECTED = CONNECTION_IDS.filter((id) => id !== "browser" && id !== "computer" && !isConnectableSkill(id));
/** As it reads once connections take effect. */
const later = readBy((one, id) => connectionsOf(one).includes(id));

describe("what a bot has", () => {
  it("has no browser once someone turned it off, connected or not", () => {
    for (const read of [{ hasBrowser }, later]) {
      expect(read.hasBrowser({ ...bot, browser: false })).toBe(false);
      expect(read.hasBrowser(withOnly({ ...bot, browser: false }, "browser"))).toBe(false);
    }
  });

  it("is read from its connections by the server itself", () => {
    expect([hasBrowser(bot), hasComputer(bot), hasBrowser({ ...bot, browser: true })]).toEqual([false, false, false]);
    expect([hasBrowser(withOnly(bot, "browser")), hasComputer(withOnly(bot, "computer"))]).toEqual([true, true]);
    expect(withConnections(bot).notConnected).toEqual(CONNECTION_IDS);
  });

  it("then has only what someone connected, each apart", () => {
    expect([later.hasBrowser(bot), later.hasComputer(bot)]).toEqual([false, false]);
    expect([later.hasBrowser(withOnly(bot, "browser")), later.hasComputer(withOnly(bot, "browser"))]).toEqual([true, false]);
    expect([later.hasBrowser(withOnly(bot, "computer")), later.hasComputer(withOnly(bot, "computer"))]).toEqual([false, true]);
  });

  it("then goes without every capability nobody connected, and keeps the ones every bot has", () => {
    const off = capabilitiesOff(later.withConnections(bot));
    expect(off.toSorted()).toEqual(CAPABILITIES_CONNECTED.toSorted());
    expect(capabilitiesOff(later.withConnections(withOnly(bot, "pages")))).toEqual(off.filter((id) => id !== "pages"));
  });

  it("then names what nobody connected apart from what someone turned off, which is not for the bot to ask", () => {
    expect(later.withConnections({ ...bot, connections: ["pages", "images"], toolsOff: ["voice", "images"], browser: false }).notConnected)
      .toEqual(CONNECTION_IDS.filter((id) => !["pages", "images", "voice", "browser"].includes(id)));
    expect(later.withConnections(withOnly(bot, ...CONNECTION_IDS.filter((id) => id !== "computer"))).notConnected).toEqual(["computer"]);
  });

  it("then still goes without what someone turned off, item by item", () => {
    // Every connection there is, so that each limit is seen to win on its own.
    for (const id of CAPABILITIES_CONNECTED) expect(capabilitiesOff(later.withConnections(withEverything({ ...bot, toolsOff: [id] })))).toEqual([id]);
    expect(capabilitiesOff(later.withConnections(withEverything({ ...bot, memoryEnabled: false })))).toEqual(["memory"]);
  });
});
