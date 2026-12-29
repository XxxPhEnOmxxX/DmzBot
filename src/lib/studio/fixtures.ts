// Made-up organisations for the tests and the preview page of the Studio, in the sizes the canvas was measured with.
import { nodeId, STUDIO_ROOT, type StudioItem, type StudioLink, type StudioNode, type StudioPlace, type StudioView } from "../../../shared/studio";

export type FixtureSize = 30 | 300 | 1200;

const UNITS = ["Contas a pagar", "Engenharia", "Manutenção", "Fiscal", "Atendimento", "Compras", "Jurídico", "Logística", "Qualidade", "Pesquisa", "Comercial", "Pessoas"];
const PEOPLE = ["Rui Teles", "Lia Moura", "Ana Prado", "Caio Lima", "Bia Nunes", "Davi Rocha", "Iara Pinto", "Hugo Reis"];
const BOTS = ["Conciliador", "Revisora", "Oficina", "Apuração", "Triagem", "Cotação", "Contratos", "Rotas", "Inspeção", "Ensaios", "Propostas", "Folha"];
const ITEMS: readonly (readonly [family: string, name: string, own: boolean])[] = [
  ["mcp", "Planilha de títulos", false], ["mcp", "Repositório de código", true], ["skill", "Conferência em duas etapas", false],
  ["skill", "Ordem de serviço", true], ["memory", "Notas do bot", true], ["folder", "Procedimentos", true], ["routine", "Resumo das 18 horas", true],
];
const TOP_UNITS = 8, UNDER_EACH = 3, PER_UNIT = 12;

/** `size` counts the nodes: the items come besides. */
export function studioFixture(size: FixtureSize): StudioView {
  const nodes: StudioNode[] = [{ id: STUDIO_ROOT, kind: STUDIO_ROOT, name: "Oficinas Aurora", can: [] }];
  const places: StudioPlace[] = [], items: StudioItem[] = [];
  const count = Math.max(3, Math.floor(size / PER_UNIT)), unit = (at: number) => nodeId("unit", `u${at % count}`);
  const named = (names: readonly string[], at: number) => (at < names.length ? names[at]! : `${names[at % names.length]!} ${Math.floor(at / names.length) + 1}`);

  for (let at = 0; at < count; at++) {
    nodes.push({ id: unit(at), kind: "unit", name: named(UNITS, at), can: [] });
    places.push(at < TOP_UNITS ? { node: unit(at), parent: STUDIO_ROOT, order: at } : { node: unit(at), parent: unit(Math.floor((at - TOP_UNITS) / UNDER_EACH)) });
    items.push({ id: `${unit(at)}:mcp`, holder: unit(at), family: "mcp", name: "Agenda compartilhada", meaning: "granted", origin: { kind: "own" }, can: [] });
  }
  for (let at = 0; at < count; at++) {
    const person = nodeId("person", `p${at}`);
    nodes.push({ id: person, kind: "person", name: named(PEOPLE, at), can: [] });
    places.push({ node: person, parent: unit(at), role: "responsible" });
    if (at % 3 === 0) places.push({ node: person, parent: unit(at + 1), role: "member" });
  }
  for (let at = 0; nodes.length < size; at++) {
    const bot = nodeId("bot", `b${at}`), withheld = at % 10 === 9, home = at % 20 === 19 ? STUDIO_ROOT : unit(at);
    nodes.push({ id: bot, kind: "bot", name: named(BOTS, at), ...(withheld && { items: "withheld" as const }), can: [] });
    places.push({ node: bot, parent: home, ...(at < count && { role: "coordinator" }) });
    if (withheld) continue;
    ITEMS.forEach(([family, name, own], index) => items.push({
      id: `${bot}:i${index}`, holder: bot, family, name, meaning: own ? "assigned" : "granted",
      origin: own ? { kind: "own" } : { kind: index === 2 && at % 4 === 0 ? "blocked" : "inherited", ...(home !== STUDIO_ROOT && { from: home }) }, can: [],
    }));
  }
  const bots = nodes.filter(({ kind }) => kind === "bot"), states = ["active", "paused", "pending"];
  const links = bots.filter((_, at) => at % 6 === 0).map((from, at): StudioLink => ({ id: `link:l${at}`, from: from.id, to: bots[(at * 6 + 7) % bots.length]!.id, kind: "agent", state: states[at % states.length]!, can: [] }));
  return { version: `fixture-${size}`, root: STUDIO_ROOT, nodes, places, items, links, unavailable: [] };
}

/** `view` with the people no unit shows, one a bot turns to, and the channels of one of them in every state. */
export function withPeople(view: StudioView): StudioView {
  const others = nodeId("people", "others"), at = (id: string) => nodeId("person", id), lia = at("o0");
  const people: StudioNode[] = [["Lia Moura"], ["Caio Lima", "inactive"], ["bia.nunes@aurora.example", "invited"], ["Davi Rocha"]].map(([name, state], index) => ({ id: at(`o${index}`), kind: "person", name: name!, ...(state && { state }), can: [] }));
  const channels = [["Web", "active"], ["Atendimento", "linked"], ["Compras", "asked"], ["Suporte interno", "waiting"], ["Oficina", "again"], ["Avisos", "open"]] as const;
  return { ...view,
    nodes: [...view.nodes, { id: others, kind: "people", name: "Outras pessoas", can: [] }, ...people.map((one) => (one.name === "Davi Rocha" ? { ...one, counts: { "person-channel": 3 } } : one))],
    places: [...view.places, { node: others, parent: STUDIO_ROOT }, ...people.map(({ id }) => ({ node: id, parent: others })), { node: at("p1"), parent: nodeId("bot", "b0"), role: "resource" }],
    items: [...view.items, ...channels.map(([name, state]): StudioItem => ({ id: `${lia}/person-channel/${name === "Web" ? "web" : name}`, holder: lia, family: "person-channel", name, state, meaning: "assigned", origin: { kind: "own" }, can: [] }))],
  };
}
