import { describe, expect, it } from "vitest";
import type { StudioAction, StudioNode, StudioView } from "../../../shared/studio";
import { layoutTree } from "./layout";
import { acrossOf, destinationsOf, dropAt, movingOf, slotOf, stepOf, type Arrange } from "./drag";
import { litFor } from "@/components/studio/use-node-drag";
import { buildTree } from "./tree";

const yes = (op: string): StudioAction => ({ op, allowed: true }), no = (op: string, reason: string): StudioAction => ({ op, allowed: false, reason });
const node = (id: string, name: string, can: StudioAction[]): StudioNode => ({ id, kind: id.split(":")[0]!, name, can });
const bot = (id: string, name: string, more: StudioAction[] = [yes("move_bot"), yes("arrange")]) => node(id, name, more);
const unit = (id: string, name: string, more: StudioAction[] = [yes("arrange"), yes("receive_bot")]) => node(id, name, more);
const base: StudioView = {
  version: "1", root: "company", unavailable: [], items: [], links: [],
  nodes: [
    node("company", "Aurora", [yes("arrange"), yes("receive_bot")]), unit("unit:pay", "Contas a pagar"), unit("unit:tax", "Fiscal"), unit("unit:lab", "Ensaios", [yes("arrange"), no("receive_bot", "manages-group")]),
    bot("bot:a", "A"), bot("bot:b", "B"), bot("bot:c", "C"), bot("bot:own", "Pessoal", [no("move_bot", "personal")]), node("person:rui", "Rui", []),
  ],
  places: [
    { node: "unit:pay", parent: "company", side: "left", order: 0 }, { node: "unit:tax", parent: "unit:pay", order: 3 }, { node: "unit:lab", parent: "company", side: "right", order: 1 },
    ...["bot:a", "bot:b", "bot:c"].map((id, order) => ({ node: id, parent: "unit:pay", order })), { node: "person:rui", parent: "unit:pay", order: 4 }, { node: "bot:own", parent: "person:rui" },
  ],
};
const PAY = "company/unit:pay", TAX = `${PAY}/unit:tax`, LAB = "company/unit:lab", A = `${PAY}/bot:a`, B = `${PAY}/bot:b`, C = `${PAY}/bot:c`;
function map(view: StudioView = base) {
  const tree = buildTree(view), layout = layoutTree(tree, new Set(tree.nodes.keys()), ({ kind }) => (kind === "unit" ? { width: 200, height: 60 } : { width: 160, height: 40 }));
  const at = (key: string, up = 0) => { const box = layout.boxes.get(key)!; return { x: box.x + box.width / 2, y: box.y + box.height / 2 + up }; };
  return { tree, layout, at, drop: (key: string, point: { x: number; y: number }) => dropAt(tree, layout, movingOf(view, tree, key)!, point) };
}
const allow = (id: string, can: StudioAction[]): StudioView => ({ ...base, nodes: base.nodes.map((one) => (one.id === id ? { ...one, can } : one)) });

describe("who may start it", () => {
  it("is who may arrange the branch or move the bot, and nobody else", () => {
    const { tree } = map();
    expect(movingOf(base, tree, A)).not.toBeNull();
    expect(movingOf(base, tree, LAB)).not.toBeNull();
    for (const key of ["company", `${PAY}/person:rui`, `${PAY}/person:rui/bot:own`, "company/none"]) expect(movingOf(base, tree, key)).toBeNull();
    const reader = allow("unit:pay", [no("arrange", "org.manage"), no("receive_bot", "manages-group")]);
    expect(movingOf(reader, tree, A)).not.toBeNull();
    const none = { ...reader, nodes: reader.nodes.map((one) => (one.id === "bot:a" ? { ...one, can: [no("move_bot", "manages-bot"), no("arrange", "org.manage")] } : one)) };
    expect(movingOf(none, tree, A)).toBeNull();
  });
});

describe("where it is dropped", () => {
  it("arranges among its siblings, after the one above", () => {
    const { at, drop } = map();
    expect(drop(A, at(B, 5))).toEqual({ kind: "arrange", parent: "unit:pay", after: "bot:b" });
    expect(drop(C, at(A, -5))).toEqual({ kind: "arrange", parent: "unit:pay", after: null });
  });
  it("is nothing where it already is, or outside everything", () => {
    const { at, drop } = map();
    expect(drop(B, at(B, 3))).toBeNull();
    expect(drop(B, at(A, 5))).toBeNull();
    expect(drop(A, { x: 9000, y: 9000 })).toBeNull();
  });
  it("moves a bot to the innermost unit under it", () => {
    const { at, drop } = map();
    expect(drop(A, at(TAX))).toEqual({ kind: "move", unit: "unit:tax", allowed: true });
  });
  it("says why a unit does not take it, and why the bot does not leave", () => {
    const { at, drop } = map();
    expect(drop(A, at(LAB))).toEqual({ kind: "move", unit: "unit:lab", allowed: false, reason: "manages-group" });
    const stays = map(allow("bot:a", [no("move_bot", "manages-bot"), yes("arrange")]));
    expect(dropAt(stays.tree, stays.layout, movingOf(allow("bot:a", [no("move_bot", "manages-bot"), yes("arrange")]), stays.tree, A)!, stays.at(TAX))).toEqual({ kind: "move", unit: "unit:tax", allowed: false, reason: "manages-bot" });
  });
  it("on the company takes the bot out of its unit", () => {
    const { at, drop } = map();
    expect(drop(A, at("company"))).toEqual({ kind: "move", unit: null, allowed: true });
  });
  it("leaves to the server what the reading does not say of a unit", () => {
    const view = allow("unit:tax", [yes("arrange")]), { tree, layout, at } = map(view);
    expect(dropAt(tree, layout, movingOf(view, tree, A)!, at(TAX))).toEqual({ kind: "move", unit: "unit:tax", allowed: true });
  });
  it("does not arrange for who only moves", () => {
    const view = allow("unit:pay", [no("arrange", "org.manage"), yes("receive_bot")]), { tree, layout, at } = map(view);
    expect(dropAt(tree, layout, movingOf(view, tree, A)!, at(B, 5))).toBeNull();
  });
  it("puts a unit on the side of the company it is dropped at, and never inside another for who may only arrange", () => {
    const { at, drop } = map();
    expect(drop(LAB, { x: at(PAY).x, y: at(PAY).y + 5 })).toEqual({ kind: "arrange", parent: "company", after: "unit:pay", side: "left" });
    expect(drop(TAX, at(LAB))).toBeNull();
  });
});

describe("the same by the menu", () => {
  it("goes one up or one down, and stops at the ends", () => {
    const { tree } = map(), step = (key: string, by: -1 | 1) => stepOf(tree, movingOf(base, tree, key)!, by);
    expect(step(B, -1)).toEqual({ kind: "arrange", parent: "unit:pay", after: null });
    expect(step(C, -1)).toEqual({ kind: "arrange", parent: "unit:pay", after: "bot:a" });
    expect(step(A, 1)).toEqual({ kind: "arrange", parent: "unit:pay", after: "bot:b" });
    expect(step(A, -1)).toBeNull();
    expect(step(TAX, 1)).toBeNull();
  });
  it("crosses the company, only for what hangs from it", () => {
    const { tree } = map();
    expect(acrossOf(tree, movingOf(base, tree, LAB)!)).toEqual({ kind: "arrange", parent: "company", after: "unit:pay", side: "left" });
    expect(acrossOf(tree, movingOf(base, tree, A)!)).toBeNull();
  });
  it("lists every other unit, with why not, and no unit at the end", () => {
    const { tree } = map();
    expect(destinationsOf(tree, movingOf(base, tree, A)!)).toEqual([
      { key: TAX, drop: { kind: "move", unit: "unit:tax", allowed: true } },
      { key: LAB, drop: { kind: "move", unit: "unit:lab", allowed: false, reason: "manages-group" } },
      { key: "company", drop: { kind: "move", unit: null, allowed: true } },
    ]);
    expect(destinationsOf(tree, movingOf(base, tree, LAB)!)).toEqual([]);
  });
});

it("marks the place between the two it goes between", () => {
  const { tree, layout, at } = map(), moving = movingOf(base, tree, A)!, drop = dropAt(tree, layout, moving, at(B, 5)) as Arrange;
  const slot = slotOf(tree, layout, moving, drop)!, b = layout.boxes.get(B)!, c = layout.boxes.get(C)!;
  expect(slot.y).toBeGreaterThanOrEqual(b.y + b.height);
  expect(slot.y).toBeLessThanOrEqual(c.y);
  expect([slot.x, slot.width]).toEqual([b.x, b.width]);
});

describe("a unit taken into another", () => {
  const changes = (id: string) => ({ ...base.nodes.find((one) => one.id === id)!, can: [yes("arrange"), yes("receive_bot"), yes("change_group")] });
  const view = { ...base, nodes: base.nodes.map((one) => (one.id.startsWith("unit:") ? changes(one.id) : one)) };

  it("goes in by the middle of the card, and between its siblings by the edge", () => {
    const { at, drop } = map(view);
    expect(drop(LAB, at(PAY, 5))).toEqual({ kind: "move", unit: "unit:pay", allowed: true });
    expect(drop(LAB, at(PAY, 22))).toEqual({ kind: "arrange", parent: "company", after: "unit:pay", side: "left" });
    expect(drop(TAX, at("company"))).toEqual({ kind: "move", unit: null, allowed: true });
  });
  it("does not go into itself nor below, and stays put over its own card", () => {
    const { at, drop } = map(view);
    expect(drop(PAY, at(TAX))).toEqual({ kind: "move", unit: "unit:tax", allowed: false, reason: "inside-itself" });
    expect(drop(PAY, at(PAY, 3))).toBeNull();
  });
  it("has the same places in the menu, with why not", () => {
    const { tree } = map(view), of = (key: string) => destinationsOf(tree, movingOf(view, tree, key)!).map(({ key: to, drop }) => [to, drop.allowed, drop.reason]);
    expect(of(PAY)).toEqual([[TAX, false, "inside-itself"], [LAB, true, undefined]]);
    expect(of(TAX)).toEqual([[LAB, true, undefined], ["company", true, undefined]]);
  });
});

describe("a tool given to a unit or to the company", () => {
  const item = (holder: string, family: string, name: string) => ({ id: `${holder}/${family}/${name}`, holder, family, name, meaning: "granted" as const, origin: { kind: "own" as const }, can: [] });
  const releases = (reason?: string): StudioView => ({
    ...base, items: [item("bot:a", "mcp", "notas"), item("unit:lab", "mcp", "notas"), item("bot:a", "memory", "rotina")],
    nodes: base.nodes.map((one) => (one.id === "company" || one.id.startsWith("unit:") || one.id.startsWith("bot:") ? { ...one, can: [...one.can, reason ? no("release_resource", reason) : yes("release_resource")] } : one)),
  });
  const NOTES = `${A}/family:bot:a:mcp/bot:a%2Fmcp%2Fnotas`, tool = { family: "mcp", name: "notas" };

  it("starts for who may release, and only with a tool", () => {
    const { tree } = map(releases());
    expect(movingOf(releases(), tree, NOTES)).toMatchObject({ arranges: false, tool });
    expect(movingOf(releases("connectors.manage"), tree, NOTES)).toBeNull();
    expect(movingOf(releases(), tree, `${A}/family:bot:a:memory/bot:a%2Fmemory%2Frotina`)).toBeNull();
  });
  it("is given to the unit under it, to the company or to a bot, and not to one that has it", () => {
    const { at, drop } = map(releases());
    expect(drop(NOTES, at(PAY))).toEqual({ kind: "move", unit: "unit:pay", allowed: true, release: tool });
    expect(drop(NOTES, at("company"))).toEqual({ kind: "move", unit: null, allowed: true, release: tool });
    expect(drop(NOTES, at(LAB))).toEqual({ kind: "move", unit: "unit:lab", allowed: false, reason: "has-tool", release: tool });
    expect(drop(NOTES, at(B))).toEqual({ kind: "move", unit: "bot:b", allowed: true, release: tool });
  });
  it("refuses a bot that has it, and says why a bot does not take it", () => {
    const have = releases(); have.items.push(item("bot:b", "mcp", "notas"));
    const kept = map(have);
    expect(kept.drop(NOTES, kept.at(B))).toEqual({ kind: "move", unit: "bot:b", allowed: false, reason: "has-tool", release: tool });
    const view = releases(), denied = { ...view, nodes: view.nodes.map((one) => (one.id === "bot:b" ? { ...one, can: [no("release_resource", "connectors.manage")] } : one)) };
    const { at, drop } = map(denied);
    expect(drop(NOTES, at(B))).toEqual({ kind: "move", unit: "bot:b", allowed: false, reason: "connectors.manage", release: tool });
  });
  it("lights the bots that would take it", () => {
    const view = releases(), { tree } = map(view), lit = litFor(tree, movingOf(view, tree, NOTES)!)!;
    expect(lit.has(B)).toBe(true);
    expect(lit.has(A)).toBe(false);
    expect(lit.has(LAB)).toBe(false);
  });
  it("is nothing on the bot that has it, nor for a short gesture inside its own unit", () => {
    const { at, drop } = map(releases());
    expect(drop(NOTES, at(A))).toBeNull();
    expect(drop(NOTES, at(NOTES, 1))).toBeNull();
  });
  it("lists in the menu the units and the company", () => {
    const { tree } = map(releases());
    expect(destinationsOf(tree, movingOf(releases(), tree, NOTES)!).map(({ key, drop }) => [key, drop.allowed])).toEqual([[PAY, true], [TAX, true], [LAB, false], ["company", true]]);
  });
});
