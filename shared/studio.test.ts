import { describe, expect, it } from "vitest";

import { nodeId, parseNodeId, studioViewSchema, type StudioView } from "./studio.ts";

const empty: StudioView = { version: "v", root: "company", nodes: [{ id: "company", kind: "company", name: "Acme", can: [] }], places: [], items: [], links: [], unavailable: [] };

describe("node ids", () => {
  it("come back as they went, whatever the id holds", () => {
    expect(nodeId("bot", "a:b")).toBe("bot:a:b");
    expect(parseNodeId(nodeId("bot", "a:b"))).toEqual({ kind: "bot", id: "a:b" });
    expect(parseNodeId("company")).toEqual({ kind: "company", id: "" });
    expect(parseNodeId(nodeId("company"))).toEqual({ kind: "company", id: "" });
  });

  it("are refused without a kind or an id", () => {
    for (const text of ["", ":", ":x", "bot:", "bot", "Bot:x"]) expect(parseNodeId(text)).toBeNull();
  });
});

describe("the reading of the structure", () => {
  it("keeps the mark of a link of the administration, which the map reads through this", () => {
    const view: StudioView = { ...empty, links: [{ id: "link:l1", from: "unit:a", to: "unit:b", kind: "agent", state: "active", administration: true, can: [] }] };
    expect(studioViewSchema.parse(view)).toEqual(view);
  });

  it("accepts a kind it doesn't know", () => {
    const view = { ...empty, nodes: [...empty.nodes, { id: "robot:1", kind: "robot", name: "Arm", can: [] }] };
    expect(studioViewSchema.parse(view)).toEqual(view);
  });

  it("refuses a meaning or an origin outside the contract", () => {
    const item = { id: "i", holder: "bot:a", family: "mcp", name: "Sheets", meaning: "granted", origin: { kind: "inherited" }, can: [] };
    expect(studioViewSchema.safeParse({ ...empty, items: [item] }).success).toBe(true);
    expect(studioViewSchema.safeParse({ ...empty, items: [{ ...item, meaning: "lent" }] }).success).toBe(false);
    expect(studioViewSchema.safeParse({ ...empty, items: [{ ...item, origin: { kind: "borrowed" } }] }).success).toBe(false);
  });

  it("holds the message channels with no field of their own", () => {
    const permissions = ["read", "reply", "start", "files", "groups", "handoff"];
    const links = ["ana", "bia"].map((bot) => ({ id: `link:sales-${bot}`, from: "channel:sales", to: `bot:${bot}`, kind: "channel", state: "on", can: [] }));
    const view: StudioView = {
      ...empty,
      nodes: [
        ...empty.nodes,
        { id: "unit:sales", kind: "unit", name: "Sales", can: [] },
        { id: "bot:ana", kind: "bot", name: "Ana", can: [] },
        { id: "bot:bia", kind: "bot", name: "Bia", can: [] },
        { id: "channel:sales", kind: "channel", name: "Sales number", state: "down", can: [{ op: "change_channel", allowed: false, reason: "wrong-path" }] },
        { id: "conversation:7", kind: "conversation", name: "Suppliers", state: "pending", can: [] },
      ],
      places: [
        { node: "unit:sales", parent: "company", side: "left", order: 0 },
        { node: "bot:ana", parent: "unit:sales", role: "coordinator" },
        { node: "bot:bia", parent: "unit:sales" },
        { node: "channel:sales", parent: "unit:sales" },
        { node: "conversation:7", parent: "channel:sales" },
      ],
      links,
      items: links.flatMap((link) => permissions.map((name) => ({ id: `${link.id}/${name}`, holder: link.id, family: "channel-permission", name, meaning: "assigned" as const, origin: { kind: "own" as const }, can: [] }))),
    };
    expect(studioViewSchema.parse(view)).toEqual(view);
    expect(view.items).toHaveLength(12);
  });
});
