import { describe, expect, it } from "vitest";

import type { BotRecord } from "../store.ts";
import type { StudioViewer } from "../studio/structure.ts";
import type { ConnectionRequest } from "../connection-requests.ts";
import { createBotConnections } from "./bot-connections.ts";

type Who = "owner" | "editor" | "boss" | "talker";
const viewer = (who: Who, permissions: string[] = []): StudioViewer => ({
  person: who,
  auth: { kind: "session", session: { userId: who }, principal: { permissions: new Set(who === "boss" ? ["bots.manage", "bots.trust", ...permissions] : permissions) } },
  visible: { bot: () => true, level: () => (who === "talker" ? "chat" : "edit"), responsibleFor: () => false },
} as unknown as StudioViewer);

const world = (bot: Partial<BotRecord>, open: ConnectionRequest[] = [], driver = "claudeAgent") => {
  const record = { id: "till", name: "Till", createdBy: "owner", ...bot } as BotRecord;
  return createBotConnections({
    bot: (id) => (id === "till" ? record : null), requests: { openFor: () => open }, profileOff: () => [], responds: () => false,
    engineOf: () => driver, may: (asker, _bot, item) => (item.includes(":") ? asker.person === "boss" : item !== "computer"), language: () => "en",
  });
};
const row = (view: ReturnType<ReturnType<typeof world>>, id: string) => view.items.find((one) => one.id === id);

describe("what a bot has, for who configures it", () => {
  it("is refused to who only talks to it, and for a bot that is not there", () => {
    expect(() => world({})(viewer("talker"), "till")).toThrowError(expect.objectContaining({ status: 404 }));
    expect(() => world({})(viewer("boss"), "nobody")).toThrowError(expect.objectContaining({ status: 404 }));
  });

  it("says where each one comes from, and who may switch it", () => {
    const view = world({ connections: ["web"] })(viewer("owner"), "till");
    expect(row(view, "memory")).toMatchObject({ origin: "minimum", on: true, can: true });
    expect(row(view, "cards")).toMatchObject({ origin: "minimum", on: true, can: false });
    expect(row(view, "web")).toMatchObject({ origin: "own", on: true, can: true });
    expect(row(view, "email")).toMatchObject({ origin: "none", on: false, can: true });
    expect(row(view, "computer")).toMatchObject({ origin: "none", can: false });
  });

  it("says what a manager closed, which only who the floor moves back for switches", () => {
    const bot = { connections: ["voice"] as const, toolsOff: ["voice"], managerLimits: { toolsOff: ["voice"] } } as unknown as Partial<BotRecord>;
    expect(row(world(bot)(viewer("owner"), "till"), "voice")).toMatchObject({ origin: "blocked", on: false, can: false });
    expect(row(world(bot)(viewer("boss"), "till"), "voice")).toMatchObject({ origin: "blocked", on: false, can: true });
  });

  it("names what the engine brings by itself, with no switch", () => {
    expect(row(world({}, [], "claudeAgent")(viewer("boss"), "till"), "subagents")).toMatchObject({ origin: "none" });
    expect(row(world({}, [], "codex")(viewer("boss"), "till"), "subagents")).toMatchObject({ origin: "engine", on: true, can: false });
  });

  it("says a built-in skill is off until it is connected, whatever the engine", () => {
    for (const driver of ["claudeAgent", "codex"]) {
      for (const id of ["dmzbot-docs", "social-posts"]) expect(row(world({}, [], driver)(viewer("boss"), "till"), id)).toMatchObject({ origin: "none", on: false, can: true });
    }
    expect(row(world({ connections: ["social-posts"] })(viewer("owner"), "till"), "social-posts")).toMatchObject({ origin: "own", on: true });
  });

  it("memory off by its own switch is said as off", () => {
    expect(row(world({ memoryEnabled: false })(viewer("owner"), "till"), "memory")).toMatchObject({ on: false, can: true });
  });

  it("lists what is missing with its reason, and whom to ask when the reader may not", () => {
    const open: ConnectionRequest[] = [
      { item: "email", origin: "bot", reason: "to send it", threadId: "t", opens: true, at: 1 },
      { item: "computer", origin: "bot", forgotten: true, at: 2 },
      { item: "browser", origin: "model", model: "support", at: 3 },
      { item: "mcp:Ledger", origin: "backup", at: 4 },
    ];
    const view = world({}, open)(viewer("owner"), "till");
    expect(view.requests).toEqual([
      { item: "email", name: expect.any(String), origin: "bot", reason: "to send it", opens: true, may: true },
      { item: "computer", name: expect.any(String), origin: "bot", forgotten: true, may: false, who: "trust" },
      { item: "browser", name: expect.any(String), origin: "model", model: "support", may: true },
      { item: "mcp:Ledger", name: "Ledger", origin: "backup", may: false, who: "connectors" },
    ]);
  });

  it("cannot tell what is missing when the list cannot be read, and says so", () => {
    const view = createBotConnections({ bot: () => ({ id: "till", createdBy: "owner" }) as BotRecord, requests: { openFor: () => null }, profileOff: () => [], responds: () => false, engineOf: () => "claudeAgent", may: () => false, language: () => "en" })(viewer("owner"), "till");
    expect(view.requests).toBeNull();
  });
});
