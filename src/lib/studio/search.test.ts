import { describe, expect, it } from "vitest";
import type { StudioView } from "../../../shared/studio";
import { studioFixture } from "./fixtures";
import { layoutTree } from "./layout";
import { openedWith } from "./opened";
import { branchTo, findNodes } from "./search";
import { buildTree } from "./tree";

const root = "company";
/** Each one: its id, its name and where it is. */
const treeOf = (nodes: readonly (readonly [id: string, name: string, ...parents: string[]])[], items: StudioView["items"] = []) => buildTree({
  version: "1", root, items, links: [], unavailable: [],
  nodes: [{ id: root, kind: root, name: "Oficinas Aurora", can: [] }, ...nodes.map(([id, name]) => ({ id, kind: id.split(":")[0]!, name, can: [] }))],
  places: nodes.flatMap(([node, , ...parents]) => parents.map((parent, order) => ({ node, parent, order }))),
});
const item = (id: string, holder: string, family: string, name: string): StudioView["items"][number] => ({ id, holder, family, name, meaning: "granted", origin: { kind: "own" }, can: [] });

describe("findNodes", () => {
  const tree = treeOf([
    ["unit:maintenance", "Manutenção", root], ["unit:legal", "Jurídico", root], ["bot:quote", "Cotação de peças", "unit:maintenance"], ["bot:tax", "Apuração", "unit:legal"],
    ["person:joao", "João da Conceição", "unit:maintenance", "unit:legal"],
  ]);
  const names = (text: string) => findNodes(tree, text).map((key) => tree.nodes.get(key)!.name);

  it.each([["manutencao", "Manutenção"], ["MANUTENÇÃO", "Manutenção"], ["juridico", "Jurídico"], ["cotacao pecas", "Cotação de peças"], ["  peças   cota ", "Cotação de peças"], ["apuraça\u0303o", "Apuração"], ["aurora", "Oficinas Aurora"]])("%s finds %s", (text, name) => {
    expect(names(text)).toEqual([name]);
  });

  it("finds a name written with its accents apart", () => {
    const apart = treeOf([["bot:a", "Inspeção".normalize("NFD"), root]]);
    expect(findNodes(apart, "inspeção")).toEqual(["company/bot:a"]);
  });

  it("gives every place of who is in two", () => {
    expect(findNodes(tree, "conceicao")).toEqual(["company/unit:legal/person:joao", "company/unit:maintenance/person:joao"]);
  });

  it.each(["", "   ", "\u0301", "zebra", "manutencao juridico"])("%j finds nothing", (text) => {
    expect(findNodes(tree, text)).toEqual([]);
  });

  it("does not take what is typed for a pattern", () => {
    const odd = treeOf([["bot:a", "Notas (2026) [fiscal]", root], ["bot:b", "Notas", root]]);
    expect(findNodes(odd, "(2026)")).toEqual(["company/bot:a"]);
    expect(findNodes(odd, ".*")).toEqual([]);
  });

  it("puts first the whole name, then its start, then the start of a word, then the rest", () => {
    const rotas = treeOf([["bot:1", "Derrotas", root], ["bot:2", "Plano de rotas", root], ["bot:3", "Rotas do litoral", root], ["bot:4", "Rotas", root]]);
    expect(findNodes(rotas, "rotas").map((key) => rotas.nodes.get(key)!.name)).toEqual(["Rotas", "Rotas do litoral", "Plano de rotas", "Derrotas"]);
  });

  it("puts bots, people and units before what they have, and leaves out the codes of the families", () => {
    const held = treeOf([["bot:z", "Agenda", root]], [item("i1", "bot:z", "agenda", "Agenda")]);
    expect(findNodes(held, "agenda").map((key) => held.nodes.get(key)!.kind)).toEqual(["bot", "item"]);
  });
});

it("branchTo gives what to open for a place to be drawn", () => {
  const tree = buildTree(studioFixture(300)), size = () => ({ width: 200, height: 60 });
  for (const text of ["folha", "ordem de servico"]) {
    const key = findNodes(tree, text)[0]!;
    expect(layoutTree(tree, new Set(), size).boxes.has(key)).toBe(false);
    const opened = openedWith(new Set(), new Map(branchTo(tree, key).map((one) => [one, true])));
    expect(layoutTree(tree, opened, size).boxes.has(key)).toBe(true);
    expect(opened.has(key)).toBe(false);
  }
  expect(branchTo(tree, tree.root)).toEqual([]);
  expect(branchTo(tree, "company/bot:gone")).toEqual([]);
});
