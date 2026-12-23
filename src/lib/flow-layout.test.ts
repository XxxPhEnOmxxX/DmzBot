import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { channelCatalog } from "../../server/event-channels/catalog";
import type { FlowDocument } from "../../shared/event-channel";
import { layoutFlow, readPositions, savePositions } from "./flow-layout";
import type { Tile } from "./node-canvas";

const FLOWS = new URL("../../server/testing/fixtures/event-flows/format-1/", import.meta.url);
const flow = (name: string) => JSON.parse(readFileSync(new URL(name, FLOWS), "utf8")) as FlowDocument;
const catalog = channelCatalog();
const apart = (a: Tile, b: Tile) => a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y;
const overlaps = (tiles: Tile[]) => tiles.flatMap((a, at) => tiles.slice(at + 1).filter((b) => !apart(a, b)).map((b) => `${a.key} ${b.key}`));

describe("a flow laid out by itself", () => {
  it.each(readdirSync(FLOWS))("goes left to right in %s, with no step over another nor a line over a step", (name) => {
    const one = flow(name), { tiles, lines } = layoutFlow(catalog, one), tile = (id: string) => tiles.find(({ key }) => key === id)!;
    expect(tiles.map(({ key }) => key).sort()).toEqual(one.nodes.map(({ id }) => id).sort());
    expect(overlaps(tiles)).toEqual([]);
    expect(lines.map(({ link }) => link)).toEqual(one.links);
    for (const { link: [from, to], points } of lines) {
      expect(tile(from.split(".")[0]!).x + tile(from.split(".")[0]!).width).toBeLessThan(tile(to).x);
      const flat = points.slice(1).map((end, at): Tile => ({ key: "line", x: points[at]!.x, y: end.y, width: end.x - points[at]!.x, height: points[at]!.y === end.y ? 0.1 : 0 })).filter(({ height }) => height > 0);
      for (const run of flat) expect(tiles.filter((one) => !apart(one, run)).map(({ key }) => key)).toEqual([]);
    }
  });
  it("draws a step nothing leads to, and links that go round", () => {
    const one = flow("work-orders.json");
    one.nodes.push({ id: "loose", type: "wait", ms: 0 }, { id: "a", type: "wait", ms: 0 }, { id: "b", type: "wait", ms: 0 });
    one.links.push(["a", "b"], ["b", "a"], ["gone", "a"]);
    const { tiles, lines } = layoutFlow(catalog, one);
    expect(tiles).toHaveLength(one.nodes.length);
    expect(overlaps(tiles)).toEqual([]);
    expect(lines.some(({ link }) => link[0] === "gone")).toBe(false);
  });
  it("keeps a step where the person left it, and its lines follow", () => {
    const { tiles, lines } = layoutFlow(catalog, flow("work-orders.json"), { close: { x: 2000, y: -300 } });
    expect(tiles.find(({ key }) => key === "close")).toMatchObject({ x: 2000, y: -300 });
    expect(lines.find(({ link }) => link[1] === "close")!.points.at(-1)).toMatchObject({ x: 2000 });
  });
});

describe("where a person left the steps", () => {
  const kept = new Map<string, string>();
  const store = { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => void kept.set(key, value), removeItem: (key: string) => void kept.delete(key) };
  it("is theirs, of one channel, without the steps that are gone", () => {
    savePositions("p_ada", "ch_1", flow("work-orders.json"), { close: { x: 1, y: 2 }, gone: { x: 3, y: 4 } }, store);
    expect(readPositions("p_ada", "ch_1", store)).toEqual({ close: { x: 1, y: 2 } });
    expect(readPositions("p_bia", "ch_1", store)).toEqual({});
    expect(readPositions("p_ada", "ch_2", store)).toEqual({});
  });
  it("leaves nothing behind once all are back in place", () => {
    savePositions("p_ada", "ch_1", flow("work-orders.json"), {}, store);
    expect(kept.size).toBe(0);
  });
});
