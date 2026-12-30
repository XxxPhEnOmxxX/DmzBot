import { afterEach, beforeEach, expect, it } from "vitest";
import type { StudioItem, StudioNode, StudioView } from "../../../shared/studio";
import { CONNECTION_IDS } from "../../../shared/connections";
import { setLocale } from "@/lib/i18n";
import { connectionWord, inWords } from "./in-words";
import { branchTo, findNodes } from "./search";
import { buildTree } from "./tree";

const node = (id: string, name: string, kind = id.split(":")[0]!): StudioNode => ({ id, kind, name, can: [] });
const channel = (name: string, key: string): StudioItem => ({ id: `person:lia/person-channel/${key}`, holder: "person:lia", family: "person-channel", name, meaning: "assigned", origin: { kind: "own" }, can: [] });
const view: StudioView = {
  version: "1", root: "company", links: [], unavailable: [],
  nodes: [node("company", "Aurora"), node("people:others", "Other people"), node("person:lia", "Lia Moura"), node("bot:web", "web")],
  places: [{ node: "people:others", parent: "company" }, { node: "person:lia", parent: "people:others" }, { node: "bot:web", parent: "company" }],
  items: [channel("web", "web"), channel("web", "c1")],
};
beforeEach(() => { setLocale("pt-BR"); });
afterEach(() => { setLocale("en"); });

it("says in the person's language what the server names by a code, and leaves every given name alone", () => {
  const said = inWords(view);
  expect(said.nodes.map(({ name }) => name)).toEqual(["Aurora", "Outras pessoas", "Lia Moura", "web"]);
  expect(said.items.map(({ name }) => name), "a channel somebody called web keeps its name").toEqual(["Web", "web"]);
});

it("says how a bot takes part in a group of a messenger, and leaves a way it does not know as it came", () => {
  const mode = (name: string): StudioItem => ({ id: `channel-group:${name}/group-mode`, holder: `channel-group:${name}`, family: "group-mode", name, meaning: "assigned", origin: { kind: "own" }, can: [] });
  expect(inWords({ ...view, items: ["called", "follows", "acts", "later"].map(mode) }).items.map(({ name }) => name))
    .toEqual(["Lê só quando é chamado", "Lê tudo e fala quando é chamado", "Lê tudo e também fala primeiro", "later"]);
});

it("calls everything that may be connected to a bot by the name its settings have, and not by its id", () => {
  const items = CONNECTION_IDS.map((id): StudioItem => ({ id: `bot:web/capability/${id}`, holder: "bot:web", family: "capability", name: id, meaning: "assigned", origin: { kind: "own" }, can: [] }));
  const said = inWords({ ...view, items }).items.map(({ name }) => name);
  expect(said).toEqual(expect.arrayContaining(["Dados e extração", "Navegador", "Computador"]));
  expect(said.filter((name, at) => name === CONNECTION_IDS[at])).toEqual([]);
});

it("is the same reading when there is nothing to say", () => {
  const plain = { ...view, nodes: [view.nodes[0]!], items: [] };
  expect(inWords(plain)).toBe(plain);
});

it("lets a person in there be found, with the way to open", () => {
  const tree = buildTree(inWords(view)), [key] = findNodes(tree, "lia");
  expect(branchTo(tree, key!).map((one) => tree.nodes.get(one)!.name)).toEqual(["Aurora", "Outras pessoas"]);
  expect(findNodes(tree, "outras pessoas")).toEqual(["company/people:others"]);
});

it("each connection has a word of its own on screen", () => {
  for (const id of CONNECTION_IDS) expect(connectionWord(id)).toBeTruthy();
});
