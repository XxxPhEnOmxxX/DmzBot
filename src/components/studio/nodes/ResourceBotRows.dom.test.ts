// @vitest-environment happy-dom
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";
import type { GroupWorkView, OrgUnitView, OrgView } from "../../../../shared/org";

vi.hoisted(() => { (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true; });
import { ResourceBotRows } from "./ResourceBotRows";

let host: HTMLDivElement, root: Root, applies: { operations: unknown[]; mark?: string }[], asksYes: boolean, reloads: number;
const settle = () => act(async () => { for (let turn = 0; turn < 40; turn += 1) await Promise.resolve(); });

const work = (more: Partial<GroupWorkView> = {}): GroupWorkView => ({ bot: null, person: null, pick: "load", types: [], resource: true, ...more });
const unit = (more: Partial<OrgUnitView> = {}): OrgUnitView => ({ id: "buy", parentId: null, name: "Compras", label: "", defaultLevel: "chat", manages: true, work: work(), ...more });
const org = (own: OrgUnitView): OrgView => ({
  version: 1, structure: true, reach: "open", units: [own, { id: "quote", parentId: "buy", name: "Cotações", label: "", defaultLevel: "chat", manages: true }, { id: "law", parentId: null, name: "Jurídico", label: "", defaultLevel: "chat", manages: false }],
  candidates: [{ id: "p1", name: "Ana", email: "ana@example.com" }],
  movable: [{ id: "led", name: "Cotador", unitId: "quote" }, { id: "buyer", name: "Comprador", unitId: "buy" }, { id: "law1", name: "Revisor", unitId: "law" }],
});
const draw = async (own: OrgUnitView) => {
  await act(async () => root.render(h(ResourceBotRows, { view: org(own), unit: own, hold: () => () => {}, reload: () => { reloads += 1; } })));
  await settle();
};
const select = (label: string) => host.querySelector<HTMLSelectElement>(`select[aria-label="${label}"]`);
const choose = async (label: string, value: string) => {
  await act(async () => { const element = select(label)!; element.value = value; element.dispatchEvent(new Event("change", { bubbles: true })); });
  await settle();
};
const button = (name: string, from: ParentNode = document) => [...from.querySelectorAll("button")].find((one) => one.textContent === name);
const press = async (name: string) => { await act(async () => button(name)!.click()); await settle(); };

beforeEach(() => {
  setLocale("en");
  applies = []; asksYes = false; reloads = 0;
  vi.stubGlobal("fetch", vi.fn(async (path: string, init?: RequestInit) => {
    const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
    if (path !== "/api/studio/apply") return reply({});
    const body = JSON.parse(String(init!.body)) as { operations: unknown[]; mark?: string };
    applies.push(body);
    const preview = { confirm: true, lines: ["Cotador is now the resource bot"], shown: [], gains: [], losses: [], hidden: false, undoable: true, mark: "m1" };
    if (asksYes && body.mark === undefined) return reply({ error: "needs a yes", preview }, 409);
    return reply({ change: "c1", undoable: true });
  }));
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); document.body.replaceChildren(); vi.unstubAllGlobals(); });

it("draws nothing without what the server sends to who manages the group", async () => {
  await draw(unit({ work: undefined, manages: false }));
  expect(host.textContent).toBe("");
});

it("shows the three rows with what holds now", async () => {
  await draw(unit({ work: work({ bot: "led", person: "p1", pick: "order" }) }));
  expect(select("Resource bot")!.value).toBe("led");
  expect(select("Turns to")!.value).toBe("p1");
  expect(select("Demands with no owner go to")!.value).toBe("order");
});

it("offers only the bots of the group and below it", async () => {
  await draw(unit());
  expect([...select("Resource bot")!.options].map((one) => one.text)).toEqual(["The one of the group above", "Cotador", "Comprador"]);
});

it("says in words that the resource bot is missing", async () => {
  await draw(unit({ work: work({ resource: false }) }));
  expect(host.textContent).toContain("The resource bot is missing");
});

it("changes the bot through the Studio's operation, and reads again", async () => {
  await draw(unit());
  await choose("Resource bot", "led");
  expect(applies).toEqual([{ operations: [{ op: "set_group_work", group: "buy", bot: "led" }] }]);
  expect(reloads).toBe(1);
});

it("clears the bot and the person with none", async () => {
  await draw(unit({ work: work({ bot: "led", person: "p1" }) }));
  await choose("Resource bot", "none");
  await choose("Turns to", "none");
  expect(applies.map((one) => one.operations[0])).toEqual([{ op: "set_group_work", group: "buy", bot: "none" }, { op: "set_group_work", group: "buy", person: "none" }]);
});

it("shows the server's preview and applies only after the yes", async () => {
  asksYes = true;
  await draw(unit());
  await choose("Resource bot", "led");
  expect(host.textContent).toContain("Cotador is now the resource bot");
  expect(reloads).toBe(0);
  await press("Apply");
  expect(applies[1]).toEqual({ operations: [{ op: "set_group_work", group: "buy", bot: "led" }], mark: "m1" });
  expect(reloads).toBe(1);
});

it("lists the bots by type in a window, and saves all of them", async () => {
  await draw(unit({ work: work({ pick: "type", types: [{ type: "obra", bots: ["led"] }] }) }));
  await press("Bots by type");
  const dialog = document.querySelector("[role=dialog]")!;
  const boxes = () => [...dialog.querySelectorAll<HTMLInputElement>("input[type=checkbox]")];
  expect(boxes().map((box) => [box.getAttribute("aria-label"), box.checked])).toEqual([["Cotador, obra", true], ["Comprador, obra", false]]);
  await act(async () => boxes()[1]!.click());
  await act(async () => button("Save", dialog)!.click());
  await settle();
  expect(applies).toEqual([{ operations: [{ op: "set_group_work", group: "buy", types: [{ type: "obra", bots: ["led", "buyer"] }] }] }]);
});
