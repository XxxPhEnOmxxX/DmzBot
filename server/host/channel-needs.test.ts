import { describe, expect, it } from "vitest";

import type { ApprovalMode } from "../../shared/approval-mode.ts";
import { providerToolAllowKey } from "../provider-tool-allow.ts";
import { createChannelNeeds } from "./channel-needs.ts";

const ORDERS = { command: "orders", args: [], env: {} };
function world(mode: ApprovalMode = "ask") {
  const one = { mode, always: [] as string[], servers: { orders: ORDERS } as Record<string, unknown>, own: [] as string[], scope: undefined as { allow: string[] } | undefined };
  const need = createChannelNeeds({
    bot: (id) => (id === "a" ? { id, name: "Ana", alwaysAllow: one.always, toolScope: one.scope, modelSelection: { instanceId: "main" } } : null),
    servers: () => one.servers, ownOf: () => one.own, mode: () => one.mode,
  });
  return Object.assign(one, { need: (what = "mcp:orders", bot = "a") => need(bot, what) });
}

describe("whether a bot may use what a channel says it needs", () => {
  it("is missing without the connection, the bot, or a kind this server knows", () => {
    const one = world("full");
    expect([one.need("mcp:other"), one.need("mcp:orders", "gone"), one.need("skill:orders"), one.need("mcp:constructor")]).toEqual(["missing", "missing", "missing", "missing"]);
  });

  it("is missing when each person connects it: nobody is behind a channel's turn", () => {
    const one = world("full");
    one.own = ["orders"];
    expect(one.need()).toBe("missing");
  });

  it("is missing when the bot's tool selection leaves the connection out: its turns don't get it", () => {
    const one = world("full");
    one.scope = { allow: ["mcp:notes:*"] };
    expect(one.need()).toBe("missing");
    one.scope = { allow: ["mcp:orders:read"] };
    expect(one.need()).toBe("by-trust");
  });

  it("follows how freely the bot acts", () => {
    expect((["ask", "edits", "custom", "auto", "full"] as const).map((mode) => world(mode).need())).toEqual(["asks", "asks", "asks", "allowed", "by-trust"]);
  });

  it("is allowed by a tool of it that is always allowed, while the connection stays the same", () => {
    const one = world();
    one.always = [providerToolAllowKey("main", "mcp__orders__read", ORDERS)!];
    expect(one.need()).toBe("allowed");
    one.servers = { orders: { ...ORDERS, command: "another" } };
    expect(one.need()).toBe("asks");
    one.servers = { orders: ORDERS };
    one.always = [providerToolAllowKey("second", "mcp__orders__read", ORDERS)!, providerToolAllowKey("main", "mcp__notes__read", ORDERS)!, "provider-tool:main:orders"];
    expect(one.need()).toBe("asks");
  });
});
