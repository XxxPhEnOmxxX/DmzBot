import { describe, expect, it } from "vitest";

import { connectionsOf } from "../../shared/connections.ts";
import { readBy } from "../connections.ts";
import type { BotRecord } from "../store.ts";
import { createConnectFirst, type ConnectFirstDeps } from "./connect-first.ts";

const later = readBy((bot, id) => connectionsOf(bot).includes(id));
const turn = { botId: "ana", threadId: "t", generation: "g", actor: "person" };

function make(deps: Partial<ConnectFirstDeps> = {}, ...bots: Partial<BotRecord>[]) {
  const all = (bots.length ? bots : [{ id: "ana", name: "Ana" }]) as BotRecord[], asked: unknown[] = [];
  const connectFirst = createConnectFirst({
    bots: () => all, sees: () => true, withConnections: later.withConnections,
    ask: async (one, input, opens) => { asked.push([one.botId, one.by, input, opens]); return { status: 200, body: { ok: true, text: "Asked." } }; },
    ...deps,
  });
  return { connectFirst, asked };
}

describe("app_settings switching on what nobody connected", () => {
  it("opens the card for each, with no reason, and changes nothing", async () => {
    const { connectFirst, asked } = make();
    const answer = await connectFirst(turn, "bots.tools", { botId: "ana", turnOn: ["images", "pages"] });
    expect(answer).toEqual({ status: 200, body: { ok: true, text: "Nothing changed yet. Asked." } });
    expect(asked).toEqual([["ana", "ana", { item: "images" }, true], ["ana", "ana", { item: "pages" }, true]]);
  });

  it("does the same for the browser, and asks for another bot in this conversation", async () => {
    const { connectFirst, asked } = make({}, { id: "ana", name: "Ana" }, { id: "bia", name: "Bia", browser: false });
    expect((await connectFirst(turn, "bots.settings", { botIds: ["bia"], browser: true }))!.status).toBe(200);
    expect(asked).toEqual([["bia", "ana", { item: "browser" }, true]]);
  });

  it("leaves to the change itself what is connected, and everything until connections take effect", async () => {
    const { connectFirst, asked } = make({}, { id: "ana", name: "Ana", connections: ["images", "browser"], toolsOff: ["images"] });
    expect(await connectFirst(turn, "bots.tools", { botId: "ana", turnOn: ["images"] })).toBeNull();
    expect(await connectFirst(turn, "bots.settings", { botId: "ana", browser: true })).toBeNull();
    expect(await connectFirst(turn, "bots.tools", { botId: "ana", turnOff: ["pages"] })).toBeNull();
    expect(await connectFirst(turn, "bots.settings", { botId: "ana", browser: false })).toBeNull();
    expect(await connectFirst(turn, "bots.name", { botId: "ana", name: "B" })).toBeNull();
    const today = make({ withConnections: readBy(() => true).withConnections });
    expect(await today.connectFirst(turn, "bots.tools", { botId: "ana", turnOn: ["images"] })).toBeNull();
    expect([...asked, ...today.asked]).toEqual([]);
  });

  it("changes nothing and asks nothing when the call also does something else", async () => {
    const { connectFirst, asked } = make({}, { id: "ana", name: "Ana", connections: ["pages"], toolsOff: ["pages"] });
    for (const [id, value] of [
      ["bots.tools", { botId: "ana", turnOn: ["images"], turnOff: ["data"] }],
      ["bots.tools", { botId: "ana", turnOn: ["images", "pages"] }],
      ["bots.settings", { botId: "ana", browser: true, memoryEnabled: false }],
    ] as const) {
      expect(await connectFirst(turn, id, value)).toEqual({ status: 409, body: { error: expect.stringContaining("a call of its own") } });
    }
    expect(asked).toEqual([]);
  });

  it("asks one bot at a time", async () => {
    const { connectFirst, asked } = make({}, { id: "ana", name: "Ana" }, { id: "bia", name: "Bia" });
    for (const target of [{ botIds: ["ana", "bia"] }, { botIds: "all" }]) {
      expect(await connectFirst(turn, "bots.tools", { ...target, turnOn: ["images"] })).toEqual({ status: 409, body: { error: expect.stringContaining("one bot at a time: Ana, Bia") } });
    }
    expect(asked).toEqual([]);
  });

  it("says nothing of a bot the person can't see, and passes on a refusal to ask", async () => {
    const hidden = make({ sees: () => false });
    expect(await hidden.connectFirst(turn, "bots.tools", { botId: "ana", turnOn: ["images"] })).toEqual({ status: 404, body: { error: "No bot has that id." } });
    expect(hidden.asked).toEqual([]);
    const refused = make({ ask: async () => ({ status: 400, body: { error: "No." } }) });
    expect(await refused.connectFirst(turn, "bots.tools", { botId: "ana", turnOn: ["images"] })).toEqual({ status: 400, body: { error: "No." } });
  });
});
