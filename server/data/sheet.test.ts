import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import type { DataBroadcast, DataScope } from "../../shared/data-surface.ts";
import type { Audience } from "../audience.ts";
import type { DataLayer } from "./layer.ts";
import { DataSheetRegistry, DataSheetStore, SHEET_FILE } from "./sheet.ts";

const dirs: string[] = [];
function freshDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "dmz-sheet-"));
  dirs.push(dir);
  return dir;
}
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });

function store(dir: string, extra: Partial<ConstructorParameters<typeof DataSheetStore>[0]> = {}) {
  const frames: DataBroadcast[] = [];
  const dropped: string[] = [];
  const sheet = new DataSheetStore({
    botId: "bot-1", dir,
    broadcast: (frame) => frames.push(frame),
    dropResult: async (name) => { dropped.push(name); },
    ...extra,
  });
  return { sheet, frames, dropped };
}

describe("DataSheetStore", () => {
  it("appends cards with increasing ids, updates in place and never reuses an id", async () => {
    const dir = freshDir();
    const { sheet, frames } = store(dir);
    const first = await sheet.addCard({ kind: "table", title: "Orders", sql: "SELECT 1", by: "bot" });
    const second = await sheet.addCard({ kind: "chart", title: "Revenue", sql: "SELECT 2", by: "bot", status: "ready" });
    expect([first.id, second.id]).toEqual(["c_1", "c_2"]);
    expect(first.status).toBe("running");
    expect(second.status).toBe("ready");

    const updated = sheet.updateCard("c_1", { title: "Orders (paid)", status: "ready", rowCount: 10, result: "c_1" });
    expect(updated).toMatchObject({ id: "c_1", title: "Orders (paid)", status: "ready", rowCount: 10, createdAt: first.createdAt });
    expect(sheet.cards().map((card) => card.id)).toEqual(["c_1", "c_2"]);
    expect(sheet.updateCard("c_9", { title: "x" })).toBeUndefined();

    await sheet.removeCard("c_2");
    const third = await sheet.addCard({ kind: "table", title: "Again", by: "person" });
    expect(third.id).toBe("c_3");
    expect(sheet.nextResultName()).toBe("q_4");
    expect(frames.length).toBe(5);
    expect(frames.at(-1)).toMatchObject({ kind: "data", botId: "bot-1" });
    expect((frames.at(-1)!.sheet as unknown as Record<string, unknown>).seq).toBeUndefined();
    expect(frames.at(-1)!.sheet.cards.map((card) => card.id)).toEqual(["c_1", "c_3"]);
  });

  it("persists across stores, keeps the counter, and fails a card left running by a restart", async () => {
    const dir = freshDir();
    const { sheet } = store(dir);
    await sheet.addCard({ kind: "table", title: "Running", sql: "SELECT 1", by: "bot" });
    await sheet.addCard({ kind: "table", title: "Done", sql: "SELECT 2", by: "bot", status: "ready" });
    await sheet.removeCard("c_2");
    const written = JSON.parse(readFileSync(join(dir, SHEET_FILE), "utf8"));
    expect(written.seq).toBe(2);

    const reopened = store(dir).sheet;
    const cards = reopened.cards();
    expect(cards).toHaveLength(1);
    expect(cards[0]).toMatchObject({ id: "c_1", status: "failed", error: { code: "cancelled" } });
    const next = await reopened.addCard({ kind: "text", title: "Note", text: "hi", by: "person", status: "ready" });
    expect(next.id).toBe("c_3");
  });

  it("persists query-only allocations without changing or broadcasting the visible sheet", () => {
    const dir = freshDir();
    const { sheet, frames } = store(dir);
    const before = sheet.sheet();
    expect(sheet.nextResultName()).toBe("q_1");
    expect(sheet.nextResultName()).toBe("q_2");
    expect(sheet.sheet()).toEqual(before);
    expect(frames).toEqual([]);
    expect(store(dir).sheet.nextResultName()).toBe("q_3");
  });

  it("keeps result allocations made after the last visible card change", async () => {
    const dir = freshDir();
    const { sheet } = store(dir);
    await sheet.addCard({ kind: "text", title: "Note", text: "hi", by: "person", status: "ready" });
    expect(sheet.nextResultName()).toBe("q_2");
    const reopened = store(dir).sheet;
    expect(reopened.nextResultName()).toBe("q_3");
    expect((await reopened.addCard({ kind: "text", title: "Next", by: "person" })).id).toBe("c_4");
  });

  it("prunes the oldest unpinned card first and drops its result table", async () => {
    const dir = freshDir();
    const { sheet, dropped } = store(dir, { cardsMax: 3 });
    await sheet.addCard({ kind: "table", title: "a", by: "bot", status: "ready", result: "c_1", pinned: true });
    await sheet.addCard({ kind: "table", title: "b", by: "bot", status: "ready", result: "c_2" });
    await sheet.addCard({ kind: "table", title: "c", by: "bot", status: "ready", result: "c_3" });
    await sheet.addCard({ kind: "table", title: "d", by: "bot", status: "ready", result: "c_4" });
    expect(sheet.cards().map((card) => card.id)).toEqual(["c_1", "c_3", "c_4"]);
    expect(dropped).toEqual(["c_2"]);
    sheet.updateCard("c_3", { pinned: true });
    sheet.updateCard("c_4", { pinned: true });
    await sheet.addCard({ kind: "table", title: "e", by: "bot", status: "ready", result: "c_5" });
    expect(sheet.cards().map((card) => card.id)).toEqual(["c_3", "c_4", "c_5"]);
    expect(dropped).toEqual(["c_2", "c_1"]);
  });

  it("starts empty from an unreadable or foreign file instead of failing the turn", () => {
    const dir = freshDir();
    writeFileSync(join(dir, SHEET_FILE), "{not json");
    expect(store(dir).sheet.sheet()).toMatchObject({ version: 1, botId: "bot-1", cards: [], sources: [] });
    writeFileSync(join(dir, SHEET_FILE), JSON.stringify({ version: 2, cards: "nope" }));
    expect(store(dir).sheet.cards()).toEqual([]);
  });

  it("records sources by name, replacing an earlier load of the same table, and carries no catalog copy", () => {
    const dir = freshDir();
    const { sheet, frames } = store(dir);
    const base = { kind: "csv" as const, source: "/tmp/orders.csv", rowCount: 3, columns: [], loadedAt: "2026-10-09T00:00:00.000Z" };
    sheet.recordSource({ name: "orders", ...base });
    sheet.recordSource({ name: "orders", ...base, rowCount: 5 });
    sheet.recordSource({ name: "people", ...base });
    expect(frames).toHaveLength(3);
    expect(sheet.sheet().sources.map((source) => [source.name, source.rowCount])).toEqual([["orders", 5], ["people", 3]]);
    expect(sheet.sheet()).not.toHaveProperty("tables");
    expect(JSON.parse(readFileSync(join(dir, SHEET_FILE), "utf8"))).not.toHaveProperty("tables");
    sheet.removeSource("orders");
    expect(sheet.sheet().sources.map((source) => source.name)).toEqual(["people"]);
  });

  it("hands out one store per layer: cards, counter and dropped results are the layer's, the bot's id and scope the frame's", async () => {
    const dir = freshDir();
    const dropped: string[] = [], sent: Array<{ frame: DataBroadcast; audience: string }> = [];
    const layer = (id: string, audience: Audience, scope: DataScope): DataLayer => ({ id, audience, scope });
    const a = layer("b1--member-a", "member:a", "member"), b = layer("b1--member-b", "member:b", "member"), room = layer("b1--room-g", "room:g", "room:g");
    const registry = new DataSheetRegistry({
      broadcast: (frame, audience) => { sent.push({ frame, audience }); },
      dropResult: async (layerId, name) => { dropped.push(`${layerId}:${name}`); }, dir: (id) => join(dir, id),
    });
    expect(registry.for("b1", a)).toBe(registry.for("b1", { ...a }));
    await registry.for("b1", a).addCard({ kind: "table", title: "of a", by: "bot", status: "ready", result: "c_1" });
    expect(registry.for("b1", b).cards()).toEqual([]);
    expect((await registry.for("b1", b).addCard({ kind: "text", title: "of b", text: "x", by: "bot", status: "ready" })).id).toBe("c_1");
    await registry.for("b1", room).addCard({ kind: "text", title: "of room", text: "x", by: "bot", status: "ready" });
    expect(sent.map(({ frame, audience }) => [audience, frame.botId, frame.scope, frame.sheet.botId, frame.sheet.scope, frame.sheet.cards.map((card) => card.title)])).toEqual([
      ["member:a", "b1", "member", "b1", "member", ["of a"]], ["member:b", "b1", "member", "b1", "member", ["of b"]], ["room:g", "b1", "room:g", "b1", "room:g", ["of room"]],
    ]);
    expect(JSON.stringify(sent.map(({ frame }) => frame))).not.toContain("member-");
    await registry.for("b1", a).removeCard("c_1");
    expect(dropped).toEqual(["b1--member-a:c_1"]);
    expect(existsSync(join(dir, a.id, SHEET_FILE))).toBe(true);
    expect(existsSync(join(dir, "b1"))).toBe(false);
  });

  it("forgets a deleted bot's stores and leaves the layers' files", async () => {
    const dir = freshDir();
    const registry = new DataSheetRegistry({ broadcast: () => {}, dropResult: async () => {}, dir: (id) => join(dir, id) });
    const layer: DataLayer = { id: "b2--member-a", audience: "member:a", scope: "member" };
    const before = registry.for("b2", layer);
    await before.addCard({ kind: "text", title: "note", text: "x", by: "person", status: "ready" });
    registry.delete("b2");
    expect(registry.for("b2", layer)).not.toBe(before);
    expect(existsSync(join(dir, layer.id, SHEET_FILE))).toBe(true);
  });

  it("forgets one layer's store, which then writes, tells and drops nothing", async () => {
    const dir = freshDir();
    const frames: DataBroadcast[] = [], dropped: string[] = [];
    const registry = new DataSheetRegistry({ broadcast: (frame) => frames.push(frame), dropResult: async (_layer, name) => { dropped.push(name); }, dir: (id) => join(dir, id) });
    const layer: DataLayer = { id: "b3--room-r1", audience: "room:r1", scope: "room:r1" };
    const held = registry.for("b3", layer);
    const card = await held.addCard({ kind: "table", title: "t", by: "bot", status: "ready", result: "q_1" });
    rmSync(join(dir, layer.id), { recursive: true });
    registry.forget(layer.id);
    const told = frames.length;
    held.nextResultName();
    held.updateCard(card.id, { title: "later" });
    await held.removeCard(card.id);
    expect(existsSync(join(dir, layer.id))).toBe(false);
    expect(frames.length).toBe(told);
    expect(dropped).toEqual([]);
    expect(registry.for("b3", layer)).not.toBe(held);
  });
});
