// @vitest-environment happy-dom
import { act, createElement as h, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { StudioNode, StudioView } from "../../../shared/studio";
import { setLocale } from "@/lib/i18n";
import type { BotState } from "@/lib/studio/bot-state";
import { studioFixture } from "@/lib/studio/fixtures";
import type { OpenedChoice } from "@/lib/studio/opened";
import { buildTree } from "@/lib/studio/tree";
import type { Bot } from "@/state/store";
import type { BotShow } from "./BotNode";
import { StudioList } from "./StudioList";
import type { PeopleActions } from "./UnitMenu";
import { setAdvancedMode } from "@/lib/interface-mode";

vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
vi.mock("./people/NewPersonModal", () => ({ NewPersonModal: ({ unit, onClose }: { unit?: string; onClose: () => void }) => h("button", { "data-new-person": unit ?? "none", onClick: onClose }, "modal") }));
const node = (id: string, name: string, more: Partial<StudioNode> = {}): StudioNode => ({ id, kind: id.split(":")[0]!, name, can: [], ...more });
const view: StudioView = {
  version: "1", root: "company", links: [], unavailable: [],
  nodes: [node("company", "Aurora"), node("unit:pay", "Contas a pagar"), node("unit:eng", "Engenharia", { state: "paused" }), node("unit:rel", "Entregas"), node("person:lia", "Lia Moura"), node("bot:led", "Conciliador"), node("bot:rev", "Revisora"), node("bot:help", "Ajudante")],
  places: [{ node: "unit:pay", parent: "company" }, { node: "unit:eng", parent: "company" }, { node: "unit:rel", parent: "unit:eng" }, { node: "person:lia", parent: "unit:rel" },
    { node: "bot:led", parent: "unit:pay" }, { node: "bot:rev", parent: "unit:rel" }, { node: "bot:help", parent: "company" }],
  items: [{ id: "i1", holder: "bot:led", family: "mcp", name: "Planilha", meaning: "granted", origin: { kind: "own" }, can: [] }],
};
const show = (id: string, state: BotState, more: Partial<Bot> = {}, line?: string): [string, BotShow] => [`bot:${id}`, { state, line, bot: { id, name: id, color: "green", messages: [], ...more } as unknown as Bot }];
const shows = new Map([show("led", "working", { unread: true }, "Conferi os boletos."), show("rev", "needs-you"), show("help", "ready")]);

let root: Root, host: HTMLElement, chosen: string[], choice: OpenedChoice;
function Held({ marked, botAsked, goTo, of = view, bots = shows, activating, people }: { marked?: ReadonlySet<string>; botAsked?: { nodes: ReadonlySet<string>; waiting: boolean }; people?: PeopleActions; goTo?: { key: string }; of?: StudioView; bots?: Map<string, BotShow>; activating?: (id: string) => (() => void) | undefined }) {
  const [opened, setOpened] = useState<OpenedChoice>(new Map());
  choice = opened;
  return h(StudioList, { view: of, tree: buildTree(of), bots, choice: opened, onChoice: setOpened, chosen: [], goTo, activating, people, marked, botAsked, onChoose: ({ id }) => chosen.push(id) });
}
const draw = (props: Parameters<typeof Held>[0] = {}) => act(() => root.render(h(Held, props)));
const row = (id: string) => [...host.querySelectorAll<HTMLElement>("[data-studio-row]")].find(({ dataset }) => dataset.key!.endsWith(id));
const press = (id: string) => act(() => row(id)!.click());

beforeEach(() => { setLocale("en"); chosen = []; host = document.body.appendChild(document.createElement("div")); root = createRoot(host); });
afterEach(() => { act(() => root.unmount()); host.remove(); });

it("has the bots by team, each with the words of the map, what is unread and its last line", () => {
  draw();
  const team = row("unit:pay")!.closest("li")!;
  expect(team.contains(row("bot:led")!)).toBe(true);
  expect(team.contains(row("bot:rev")!)).toBe(false);
  expect(row("bot:led")!.textContent).toBe("ConciliadorUnreadWorkingConferi os boletos.");
  expect(row("bot:rev")!.textContent).toContain("Needs you");
  expect(row("bot:rev")!.textContent).not.toContain("Unread");
  expect(row("bot:help")!.closest("li")!.parentElement!.closest("li"), "a bot of no team").toBeNull();
  expect(host.textContent, "what a bot has is for the map").not.toContain("Planilha");
});

it("closes a team, which then says what waits inside, and opens it again", () => {
  draw();
  expect(row("unit:eng")!.getAttribute("aria-expanded")).toBe("true");
  press("unit:eng");
  expect(row("bot:rev")).toBeUndefined();
  expect(row("unit:eng")!.getAttribute("aria-expanded")).toBe("false");
  expect(row("unit:eng")!.textContent).toContain("1 needs you");
  expect(row("unit:eng")!.textContent).toContain("Paused");
  expect([...choice]).toEqual([["company/unit:eng", false]]);
  press("unit:eng");
  expect(row("bot:rev")).toBeDefined();
});

it("says on a closed team that something inside is unread", () => {
  draw();
  expect(row("unit:pay")!.textContent).not.toContain("Unread");
  press("unit:pay");
  expect(row("unit:pay")!.textContent).toContain("Unread");
});

it("opens a bot's conversation, and a person from their row, with no button beside one who has no bot", () => {
  draw();
  press("bot:led");
  press("person:lia");
  expect(chosen).toEqual(["bot:led", "person:lia"]);
  expect(row("person:lia")!.parentElement!.querySelector("button[aria-expanded]")).toBeNull();
});

it("opens a person who has a bot from their row, and shows or hides the bot from a button beside it", () => {
  draw({ of: { ...view, nodes: [...view.nodes, node("bot:own", "Ajudante da Lia")], places: [...view.places, { node: "bot:own", parent: "person:lia" }] } });
  press("person:lia");
  expect(chosen).toEqual(["person:lia"]);
  expect(row("bot:own")).toBeUndefined();
  act(() => host.querySelector<HTMLButtonElement>('button[aria-label="Open Lia Moura, 1 inside"]')!.click());
  expect(row("bot:own")).toBeDefined();
  act(() => host.querySelector<HTMLButtonElement>('button[aria-label="Close Lia Moura"]')!.click());
  expect(row("bot:own")).toBeUndefined();
  expect(chosen).toEqual(["person:lia"]);
});

it("opens the way to a place that was searched for and gives it the focus", () => {
  draw();
  press("unit:eng");
  draw({ goTo: { key: "company/unit:eng/unit:rel/bot:rev" } });
  expect(document.activeElement).toBe(row("bot:rev"));
});

it("is lists inside lists, with names, and every row is tall enough for a finger", () => {
  draw();
  const list = host.querySelector("ul")!;
  expect(list.getAttribute("aria-label")).toBe("Bots by team");
  expect(row("bot:rev")!.closest("ul")!.parentElement!.closest("ul")!.closest("li")!.contains(row("unit:eng")!)).toBe(true);
  for (const one of host.querySelectorAll("[data-studio-row]")) expect(one.className).toContain("min-h-11");
});

it("draws at first no more than the map does of a large organisation", () => {
  const large = studioFixture(1200);
  draw({ of: large, bots: new Map() });
  expect(host.querySelectorAll("[data-studio-row]").length).toBeLessThanOrEqual(60);
});

it("has the other people closed, counted as people, and says in words how each account is", () => {
  const people: StudioView = { ...view,
    nodes: [...view.nodes, node("people:others", "Other people"), node("person:new", "new@acme.test", { state: "invited" }), node("person:off", "Caio", { state: "inactive" })],
    places: [...view.places, { node: "people:others", parent: "company" }, { node: "person:new", parent: "people:others" }, { node: "person:off", parent: "people:others" }, { node: "person:lia", parent: "bot:rev", role: "resource" }],
  };
  draw({ of: people });
  expect(row("people:others")!.textContent).toBe("Other people2 people");
  expect(row("person:new")).toBeUndefined();
  press("people:others");
  expect(row("person:new")!.textContent).toContain("Invited");
  expect(row("person:off")!.textContent).toContain("Turned off");
  expect(row("bot:rev/person:lia")!.textContent).toContain("Gets what the bot can't resolve");
});

it("says that a team is being put together, and activates it from its own button", () => {
  const activated: string[] = [], of = { ...view, nodes: view.nodes.map((one) => (one.id === "unit:pay" ? { ...one, state: "assembling" } : one)) };
  draw({ of, activating: (id) => (id === "unit:pay" ? () => activated.push(id) : undefined) });
  expect(row("unit:pay")!.textContent).toContain("Being put together");
  const buttons = [...host.querySelectorAll<HTMLButtonElement>("button:not([data-studio-row])")];
  expect(buttons.map((one) => one.getAttribute("aria-label"))).toEqual(["Activate the group Contas a pagar"]);
  act(() => buttons[0]!.click());
  expect(activated).toEqual(["unit:pay"]);
  expect(row("unit:pay")!.getAttribute("aria-expanded")).toBe("true");
});

it("says how a messenger channel is doing, and counts no bots on it", () => {
  setAdvancedMode(true);
  draw({ of: { ...view, nodes: [...view.nodes, node("channel:tg", "Portaria", { state: "down" })], places: [...view.places, { node: "channel:tg", parent: "company" }] } });
  expect(row("channel:tg")!.textContent).toContain("Not answering");
  expect(row("channel:tg")!.textContent).not.toContain("bots");
  setAdvancedMode(false);
});

it("says in words that a service refused the channel, though the reading does not say why", () => {
  setAdvancedMode(true);
  draw({ of: { ...view, nodes: [...view.nodes, node("channel:tg", "Portaria", { state: "refused" })], places: [...view.places, { node: "channel:tg", parent: "company" }] } });
  expect(row("channel:tg")!.textContent).toContain("Refused by the service");
  setAdvancedMode(false);
});

it("opens a channel from its row, and shows or hides its groups from a button beside it", () => {
  setAdvancedMode(true);
  const places = [...view.places, { node: "channel:tg", parent: "company" }];
  draw({ of: { ...view, nodes: [...view.nodes, node("channel:tg", "Portaria", { state: "on" }), node("channel-group:g1", "Suppliers", { state: "active" })], places: [...places, { node: "channel-group:g1", parent: "channel:tg" }] } });
  press("channel:tg");
  expect(chosen).toEqual(["channel:tg"]);
  expect(row("channel-group:g1")).toBeUndefined();
  act(() => host.querySelector<HTMLButtonElement>('button[aria-label="Groups · Portaria"]')!.click());
  expect(row("channel-group:g1")).toBeDefined();
  expect(chosen).toEqual(["channel:tg"]);
  setAdvancedMode(false);
});

it("offers a new person at the top to who may invite, with no group chosen, since the window asks for it", () => {
  const invite = () => [...host.querySelectorAll("button")].find((one) => one.textContent === "New person");
  draw();
  expect(invite()).toBeUndefined();
  draw({ people: { invites: () => false, personOf: () => undefined } });
  expect(invite()).toBeUndefined();
  draw({ people: { invites: (id) => id === "company", personOf: () => undefined } });
  act(() => invite()!.click());
  expect(host.querySelector("[data-new-person]")!.getAttribute("data-new-person")).toBe("none");
  act(() => host.querySelector<HTMLButtonElement>("[data-new-person]")!.click());
  expect(host.querySelector("[data-new-person]")).toBeNull();
});

it("says on the row where a request of a bot would act, and that it waits", () => {
  draw({ botAsked: { nodes: new Set(["bot:led"]), waiting: false } });
  expect(row("bot:led")!.textContent).toContain("Preview");
  draw({ botAsked: { nodes: new Set(["bot:led"]), waiting: true } });
  expect(row("bot:led")!.textContent).toContain("A bot's request is waiting");
});

it("leaves to a request the row where it is told: no outline of a change there until it is answered", () => {
  const marked = new Set(["bot:led"]);
  draw({ marked, botAsked: { nodes: new Set(["bot:led"]), waiting: false } });
  expect([row("bot:led")!.dataset.studioChanged, row("bot:led")!.className.includes("outline-accent")]).toEqual([undefined, false]);
  draw({ marked });
  expect([row("bot:led")!.dataset.studioChanged, row("bot:led")!.className.includes("outline-accent")]).toEqual(["own", true]);
});
