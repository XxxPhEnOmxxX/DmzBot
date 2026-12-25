import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import type { FlowDocument } from "../../shared/event-channel.ts";
import type { Permission } from "../../shared/identity/permissions.ts";
import type { Channel } from "../event-channels/store.ts";
import { type ChannelBot, createChannelReadiness, type NeedState } from "./event-channel-readiness.ts";

const flow = JSON.parse(readFileSync(new URL("../testing/fixtures/event-flows/format-1/work-orders.json", import.meta.url), "utf8")) as FlowDocument;

const asking = JSON.parse(readFileSync(new URL("../testing/fixtures/event-flows/format-1/poll-orders.json", import.meta.url), "utf8")) as FlowDocument;

function world() {
  const channel: Channel = { id: "ch_1", author: "p_old", state: "draft", pausedReason: null, connected: true, wasOn: false, revision: 1, flow: structuredClone(flow), slots: { "north-team": { bots: ["a"] }, "south-team": { bots: ["b"] } }, log: true };
  const bots: Record<string, ChannelBot> = { a: { ready: true, owner: null }, b: { ready: true, owner: null } };
  const one = {
    channel, bots, secret: true, units: ["u_desk"], responds: ["u_desk"], held: new Set<Permission>(["webhooks.create", "bots.trust"]) as ReadonlySet<Permission> | null,
    levels: { a: "chat", b: "edit" } as Record<string, "none" | "view" | "chat" | "edit">, need: "allowed" as NeedState, tool: "allowed" as NeedState,
  };
  const { lacks: ready } = createChannelReadiness({
    channels: { secret: () => (one.secret ? "s" : null), callSecret: () => null },
    people: { permissionsOf: (person) => (person === "p_new" ? one.held : null) },
    level: (_person, bot) => one.levels[bot] ?? "none", bot: (id) => bots[id] ?? null, need: () => one.need, tool: () => one.tool, members: (filling) => ("bots" in filling ? filling.bots : []),
    units: () => new Map(one.units.map((id) => [id, id])), respondsFor: (person, unit) => person === "p_new" && one.responds.includes(unit),
  });
  return Object.assign(one, { check: (to?: "on" | "watching") => ready(channel, "p_new", to) });
}

describe("what a channel lacks to be turned on", () => {
  it("is nothing when all holds", () => { expect(world().check()).toEqual([]); });

  it("is a secret, for a source that is called", () => {
    const one = world();
    one.secret = false;
    expect(one.check()).toEqual([{ code: "no-secret" }]);
  });

  describe("when it asks its system", () => {
    const polling = (call: Record<string, unknown>) => {
      const one = world();
      one.secret = false;
      one.channel.flow = structuredClone(asking);
      (one.channel.flow.nodes[0]!.poll as { call: unknown }).call = call;
      one.channel.slots = { planner: { bots: ["a"] }, reader: { bots: ["b"] } };
      return one;
    };
    const app = { kind: "app", app: "orders", tool: "ORDERS_LIST" };

    it("is no incoming secret", () => { expect(polling(app).check()).toEqual([]); });

    it("is the bot it asks as, even to only watch", () => {
      const one = polling(app);
      one.levels.b = "view";
      for (const to of ["on", "watching"] as const) expect(one.check(to), to).toEqual([{ code: "author-lacks-access", slot: "reader", bot: "b" }]);
      delete one.channel.slots.reader;
      for (const to of ["on", "watching"] as const) expect(one.check(to), to).toEqual([{ code: "slot-empty", slot: "reader" }]);
    });

    it("is one bot alone to ask as, even where that slot is also woken", () => {
      const one = polling(app);
      one.channel.slots.reader = { bots: ["a", "b"] };
      for (const to of ["on", "watching"] as const) expect(one.check(to), to).toEqual([{ code: "slot-group", slot: "reader" }]);
      one.channel.slots.reader = { team: "t" };
      expect(one.check()).toEqual([{ code: "slot-group", slot: "reader" }]);
    });

    it("is the secret its call names and nobody gave", () => {
      expect(polling({ kind: "http", url: "https://api.example.com/orders", secret: "orders-key" }).check()).toEqual([{ code: "no-call-secret" }]);
    });

    it("is the tool of a server that its bot lacks, or would ask before using, even to only watch", () => {
      const one = polling({ kind: "mcp", server: "orders", tool: "list_orders" }), at = { slot: "reader", bot: "b", need: "mcp:orders:list_orders" };
      one.tool = "by-trust";
      expect(one.check()).toEqual([]);
      one.held = new Set<Permission>(["webhooks.create"]);
      for (const [state, code] of [["missing", "need-missing"], ["asks", "need-asks"], ["by-trust", "author-lacks-trust"]] as const) {
        one.tool = state;
        for (const to of ["on", "watching"] as const) expect(one.check(to), state).toEqual([{ code, ...at }]);
      }
    });
  });

  it("is whoever turns it on being active, with the permission", () => {
    const one = world();
    one.held = new Set(["bots.trust"]);
    expect(one.check()).toEqual([{ code: "author-lacks-permission" }]);
    one.held = null;
    expect(one.check()).toContainEqual({ code: "author-inactive" });
  });

  it("is somebody in each slot the flow names", () => {
    const one = world();
    one.channel.slots = { "north-team": { bots: ["a", "b"] }, unused: { team: "nobody" } };
    expect(one.check()).toEqual([{ code: "slot-empty", slot: "south-team" }]);
    one.channel.slots = { "north-team": { team: "nobody" }, "south-team": { bots: [] } };
    expect(one.check()).toEqual([{ code: "slot-empty", slot: "north-team" }, { code: "slot-empty", slot: "south-team" }]);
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

  it("to only watch, is its source and its author: it wakes no bot", () => {
    const one = world();
    one.channel.slots = {};
    expect(one.check("watching")).toEqual([]);
    one.secret = false;
    one.held = null;
    expect(one.check("watching")).toEqual([{ code: "no-secret" }, { code: "author-inactive" }]);
  });
});

describe("a channel of a group", () => {
  const owned = () => { const one = world(); one.channel.unit = "u_desk"; return one; };

  it("is turned on by who responds for the group, or who manages every bot", () => {
    expect(owned().check()).toEqual([]);
    const boss = owned();
    boss.responds = [];
    boss.held = new Set<Permission>(["webhooks.create", "bots.trust", "bots.manage"]);
    expect(boss.check()).toEqual([]);
  });

  it("lacks its author when they no longer respond for it, and lacks the group once it is archived", () => {
    const one = owned();
    one.responds = [];
    for (const to of ["on", "watching"] as const) expect(one.check(to), to).toEqual([{ code: "author-lacks-group" }]);
    one.units = [];
    expect(one.check()).toEqual([{ code: "owner-gone" }]);
  });
});
