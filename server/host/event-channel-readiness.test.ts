import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import type { FlowDocument } from "../../shared/event-channel.ts";
import type { Permission } from "../../shared/identity/permissions.ts";
import type { Channel } from "../event-channels/store.ts";
import { type ChannelBot, createChannelReadiness, type NeedState } from "./event-channel-readiness.ts";

const flow = JSON.parse(readFileSync(new URL("../testing/fixtures/event-flows/format-1/work-orders.json", import.meta.url), "utf8")) as FlowDocument;

function world() {
  const channel: Channel = { id: "ch_1", author: "p_old", state: "draft", pausedReason: null, connected: true, wasOn: false, revision: 1, flow: structuredClone(flow), slots: { "north-team": { bots: ["a"] }, "south-team": { bots: ["b"] } }, log: true };
  const bots: Record<string, ChannelBot> = { a: { ready: true, owner: null }, b: { ready: true, owner: null } };
  const one = {
    channel, bots, secret: true, held: new Set<Permission>(["webhooks.create", "bots.trust"]) as ReadonlySet<Permission> | null,
    levels: { a: "chat", b: "edit" } as Record<string, "none" | "view" | "chat" | "edit">, need: "allowed" as NeedState, wakes: true,
  };
  const ready = createChannelReadiness({
    channels: { get: (id) => (id === channel.id ? channel : null), secret: () => (one.secret ? "s" : null) },
    people: { permissionsOf: (person) => (person === "p_new" ? one.held : null) },
    level: (_person, bot) => one.levels[bot] ?? "none", bot: (id) => bots[id] ?? null, need: () => one.need, wakes: () => one.wakes,
  });
  return Object.assign(one, { check: (to?: "on" | "watching") => ready("ch_1", "p_new", to) });
}

describe("what a channel lacks to be turned on", () => {
  it("is nothing when all holds", () => { expect(world().check()).toEqual([]); });

  it("is a secret, and a source that sends by webhook", () => {
    const one = world();
    one.secret = false;
    one.channel.flow.nodes.find((node) => node.type === "source")!.mode = "poll";
    expect(one.check()).toEqual([{ code: "polls" }, { code: "no-secret" }]);
  });

  it("is whoever turns it on being active, with the permission", () => {
    const one = world();
    one.held = new Set(["bots.trust"]);
    expect(one.check()).toEqual([{ code: "author-lacks-permission" }]);
    one.held = null;
    expect(one.check()).toContainEqual({ code: "author-inactive" });
  });

  it("is one bot in each slot the flow names", () => {
    const one = world();
    one.channel.slots = { "north-team": { bots: ["a", "b"] }, unused: { team: "t" } };
    expect(one.check()).toEqual([{ code: "slot-group", slot: "north-team" }, { code: "slot-empty", slot: "south-team" }]);
    one.channel.slots = { "north-team": { team: "t" }, "south-team": { bots: [] } };
    expect(one.check()).toEqual([{ code: "slot-group", slot: "north-team" }, { code: "slot-empty", slot: "south-team" }]);
  });

  it("is a bot that works, that is the organization's and that the author talks to", () => {
    const one = world(), of = (code: string) => [{ code, slot: "north-team", bot: "a" }];
    one.bots.a!.ready = false;
    expect(one.check()).toEqual(of("bot-off"));
    delete one.bots.a;
    expect(one.check()).toEqual(of("bot-off"));
    one.bots.a = { ready: true, owner: "p_new" };
    expect(one.check()).toEqual(of("bot-personal"));
    one.bots.a = { ready: true, owner: null };
    one.levels.a = "view";
    expect(one.check()).toEqual(of("author-lacks-access"));
  });

  it("is each need the bot lacks or would stop to ask for", () => {
    const one = world(), of = (code: string) => ["north-team", "south-team"].map((slot, at) => ({ code, slot, bot: "ab"[at], need: "mcp:orders" }));
    one.need = "missing";
    expect(one.check()).toEqual(of("need-missing"));
    one.need = "asks";
    expect(one.check()).toEqual(of("need-asks"));
    one.need = "by-trust";
    expect(one.check()).toEqual([]);
    one.held = new Set(["webhooks.create"]);
    expect(one.check()).toEqual(of("author-lacks-trust"));
  });

  it("is a server that wakes bots, besides whatever else is missing", () => {
    const one = world();
    one.wakes = false;
    expect(one.check()).toEqual([{ code: "waking-off" }]);
    one.bots.a!.ready = false;
    expect(one.check()).toEqual([{ code: "waking-off" }, { code: "bot-off", slot: "north-team", bot: "a" }]);
  });

  it("to only watch, is its source and its author: it wakes no bot", () => {
    const one = world();
    one.wakes = false;
    one.channel.slots = {};
    expect(one.check("watching")).toEqual([]);
    one.secret = false;
    one.held = null;
    expect(one.check("watching")).toEqual([{ code: "no-secret" }, { code: "author-inactive" }]);
  });

  it("refuses a channel that is gone", () => {
    const ready = createChannelReadiness({ channels: { get: () => null, secret: () => "s" }, people: { permissionsOf: () => null }, level: () => "none", bot: () => null, need: () => "missing", wakes: () => true });
    expect(() => ready("ch_1", "p_new")).toThrow(expect.objectContaining({ status: 404 }));
  });
});
