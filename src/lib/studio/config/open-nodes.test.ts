import { describe, expect, it, vi } from "vitest";

import { CONFIG_MATRIX } from "@/testing/bot-config-matrix";
import { createOpenNodes, FAMILIES, openSize } from "./open-nodes";

describe("what is open on each bot", () => {
  it("is one thing at a time on a bot, and one on each of several", () => {
    const open = createOpenNodes();
    open.open("bot:a", "memory");
    open.open("bot:b", "card");
    open.open("bot:a", "tools");
    expect([open.of("bot:a"), open.of("bot:b"), open.of("bot:c")]).toEqual(["tools", "card", null]);
    open.close("bot:a");
    expect([open.of("bot:a"), open.of("bot:b")]).toEqual([null, "card"]);
  });

  it("closes with a bot that left the reading, and stays closed if it comes back", () => {
    const open = createOpenNodes();
    open.open("bot:a", "memory");
    open.open("bot:b", "skills");
    open.keep((bot) => bot !== "bot:a");
    open.keep(() => true);
    expect([open.of("bot:a"), open.of("bot:b")]).toEqual([null, "skills"]);
  });

  it("is told only when it changes, until whoever listens leaves", () => {
    const open = createOpenNodes(), heard = vi.fn(), leave = open.subscribe(heard);
    open.open("bot:a", "memory");
    open.open("bot:a", "memory");
    open.keep(() => true);
    open.close("bot:b");
    expect(heard).toHaveBeenCalledTimes(1);
    open.close("bot:a");
    expect(heard).toHaveBeenCalledTimes(2);
    leave();
    open.open("bot:a", "card");
    expect(heard).toHaveBeenCalledTimes(2);
  });

  it("has a family for every node the configuration names", () => {
    // Channels came after the matrix (2026-12-27-84): the old window had no section of them.
    expect(new Set([...CONFIG_MATRIX.flatMap(({ place }) => place.node ?? []), "channels"])).toEqual(new Set(FAMILIES));
  });
});

describe("the room the tree keeps for an open node", () => {
  const map = { width: 1200, height: 800 };
  /** What the box takes of the screen at the smallest zoom it is drawn at. */
  const seen = (size: { width: number; height: number }) => ({ width: Math.floor(size.width * 0.78), height: Math.floor(size.height * 0.78) });

  it("is 360 pixels wide for a node and 440 for the card, as tall as what it holds", () => {
    expect(seen(openSize("memory", { height: 300 }, map))).toEqual({ width: 360, height: 300 });
    expect(seen(openSize("card", { height: 300 }, map))).toEqual({ width: 440, height: 300 });
  });

  it("is never taller than 70% of the map, nor wider than it", () => {
    expect(seen(openSize("card", { height: 5000 }, map)).height).toBe(560);
    expect(seen(openSize("card", { height: 300 }, { width: 400, height: 800 })).width).toBe(400);
  });

  it("has room for a node not measured yet", () => {
    expect(openSize("memory", null, map).height).toBeGreaterThan(0);
  });
});
