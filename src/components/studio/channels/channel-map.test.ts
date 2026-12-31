// The channel on the map (2026-12-27-87, T19b): where it opens, and the bot's family of channels.
import { describe, expect, it } from "vitest";
import type { StudioView } from "../../../../shared/studio";
import { expandAll, openedAt, treeAt } from "@/lib/studio/detail";
import { createOpenNodes, FAMILIES, type OpenWhat } from "@/lib/studio/config/open-nodes";
import { arrangeOpen, CODES, familyOf, openPlaces } from "@/lib/studio/config/open-tree";
import { buildTree } from "@/lib/studio/tree";

const view: StudioView = {
  version: "1", root: "company", unavailable: [], items: [],
  nodes: ["company", "bot:led", "channel:tg", "channel-group:g1"].map((id) => ({ id, kind: id.split(":")[0]!, name: id, can: [] })),
  places: [{ node: "bot:led", parent: "company" }, { node: "channel:tg", parent: "company" }, { node: "channel-group:g1", parent: "channel:tg" }],
  links: [{ id: "channel-link:l1", from: "channel:tg", to: "bot:led", kind: "channel", state: "active", can: [] }],
};
const CHANNEL = "company/channel:tg";
const show = (id: string, what: OpenWhat, near = true) => {
  const showing = { detail: 4 as const, look: "structure" as const, advanced: true };
  const { tree: whole, at } = openPlaces(buildTree(view), view, new Map([[id, what]]));
  return { at, ...arrangeOpen(whole, treeAt(whole, showing), openedAt(whole, { ...showing, choice: expandAll(whole) }), at, near) };
};

describe("a channel on the map", () => {
  it("opens in its own place, keeping the groups under it", () => {
    const { at, tree } = show("channel:tg", "channel");
    expect([...at]).toEqual([[CHANNEL, { bot: "channel:tg", what: "channel" }]]);
    expect(tree.nodes.get(CHANNEL)!.children).toHaveLength(1);
  });

  it("does not open for who is not told of it", () => {
    expect(show("channel:other", "channel").at.size).toBe(0);
  });

  it("is a family of the bot's, which opens with nothing but links to it", () => {
    expect(FAMILIES).toContain("channels");
    expect([CODES.channels, familyOf("channel")]).toEqual([["channel"], "channels"]);
    const { at, tree } = show("bot:led", "channels"), key = [...at.keys()][0]!;
    expect(tree.nodes.get(key)).toMatchObject({ kind: "family", name: "channel" });
  });

  it("keeps one thing open on each node", () => {
    const nodes = createOpenNodes();
    nodes.open("channel:tg", "channel");
    nodes.open("bot:led", "channels");
    expect([...nodes.all()]).toEqual([["channel:tg", "channel"], ["bot:led", "channels"]]);
  });
});
