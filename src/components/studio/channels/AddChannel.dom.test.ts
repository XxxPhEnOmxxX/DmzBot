// @vitest-environment happy-dom
// The way to a new channel: from the node of a group, of the company or of one's own bot, only where the reading allows it, on to its connection.
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";
import { phoneLayerBack } from "@/lib/phone-layers";
import type { OrgView } from "../../../../shared/org";
import type { StudioView } from "../../../../shared/studio";
import { MESSENGER_KIND, type MessengerKindView } from "../../../../shared/messengers";

const live = vi.hoisted(() => { (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true; return { org: null as unknown }; });
vi.mock("@/lib/use-org-view", () => ({ useOrgView: () => live.org, useOrgRead: () => ({ view: live.org, failed: false, again: () => {} }) }));
vi.mock("@/state/store-select", async (original) => ({ ...await original<typeof import("@/state/store-select")>(), useStoreSelector: (pick: (state: unknown) => unknown) => pick({ bots: [{ id: "led", name: "Ledger" }, { id: "mine", name: "DmzBot", defaultBot: { person: "p1" } }] }) }));
import { CompanyOpen } from "../nodes/CompanyOpen";
import { UnitOpen } from "../nodes/UnitOpen";
import { ChannelFamily } from "./ChannelFamily";

let host: HTMLDivElement, root: Root, operations: unknown[], channels: unknown[], reload: ReturnType<typeof vi.fn<() => void>>;
const settle = () => act(async () => { for (let turn = 0; turn < 60; turn += 1) await Promise.resolve(); await new Promise((go) => setTimeout(go, 0)); });
const reading = (allowed: boolean): StudioView => ({ version: "1", root: "company", places: [], links: [], unavailable: [], items: [],
  nodes: (["company", "unit:buy", "bot:led"] as const).map((id) => ({ id, kind: id === "company" ? "company" : id === "unit:buy" ? "unit" : "bot", name: id, can: [{ op: "add_channel", allowed }] })) });
const draw = async (at: "company" | "unit" | "bot", allowed = true) => {
  const view = reading(allowed), props = { view, hold: () => () => {}, reload };
  await act(async () => root.render(at === "company" ? h(CompanyOpen, props) : at === "unit" ? h(UnitOpen, { ...props, node: "unit:buy" }) : h(ChannelFamily, { ...props, bot: "bot:led" })));
  await settle();
};
const button = (name: string) => [...document.querySelectorAll<HTMLButtonElement>("button")].find((one) => (one.getAttribute("aria-label") ?? one.textContent) === name);
const press = async (name: string) => { await act(async () => button(name)!.click()); await settle(); };
const dialog = () => document.querySelector("[data-studio-modal]")?.textContent ?? null;
const type = async (value: string) => {
  const input = document.querySelector<HTMLInputElement>("[data-studio-modal] input")!;
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value); input.dispatchEvent(new Event("input", { bubbles: true })); });
};

beforeEach(() => {
  setLocale("en"); operations = []; channels = []; reload = vi.fn<() => void>();
  live.org = { version: 1, structure: false, reach: "open", units: [{ id: "buy", parentId: null, name: "Compras", label: "", defaultLevel: "chat", manages: false }] } satisfies OrgView;
  vi.stubGlobal("fetch", vi.fn(async (path: string, init?: RequestInit) => {
    const reply = (body: object) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
    if (path === "/api/messengers/kinds") return reply({ kinds: [{ kind: MESSENGER_KIND.telegram, fields: [{ name: "token", secret: true }], simulated: false }] satisfies MessengerKindView[] });
    if (path === "/api/messengers") return reply({ channels, policy: "allow", startsHeld: false });
    if (path === "/api/studio/apply") {
      const operation = JSON.parse(String(init!.body)).operations[0];
      operations.push(operation);
      channels = [{ id: "n1", kind: operation.kind, name: operation.name, place: operation.place, own: false, on: false, state: "off", revision: 1, manages: true, settings: {}, gaps: {}, links: [], hidden: false }];
      return reply({ change: "x", undoable: true });
    }
    return reply({});
  }));
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); document.body.replaceChildren(); vi.unstubAllGlobals(); });

for (const [at, place] of [["unit", { at: "unit", id: "buy" }], ["company", { at: "company" }], ["bot", { at: "bot", id: "led" }]] as const) {
  it(`creates a channel from the ${at}'s node and goes on to connect it`, async () => {
    await draw(at);
    await press("New channel");
    await type("Purchasing");
    const answers = document.querySelector<HTMLSelectElement>('[data-studio-modal] select[aria-label="Answers when no other does"]');
    if (answers) await act(async () => { Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!.call(answers, "led"); answers.dispatchEvent(new Event("change", { bubbles: true })); });
    await press("Create channel");
    expect(operations).toEqual([{ op: "add_channel", kind: MESSENGER_KIND.telegram, name: "Purchasing", place, ...(answers ? { bot: { bot: "led" } } : {}) }]);
    expect(Boolean(answers)).toBe(place.at !== "bot");
    expect(reload).toHaveBeenCalled();
    expect(dialog()).toContain("Connect Purchasing");
    expect(dialog()).toContain("Bot token");
  });

  it(`offers nothing on the ${at}'s node where the reading does not allow it`, async () => {
    await draw(at, false);
    expect(button("New channel")).toBeUndefined();
  });
}

it("closes the window on a phone's back, leaving the node", async () => {
  await draw("unit");
  await press("New channel");
  expect(dialog()).not.toBeNull();
  await act(async () => phoneLayerBack());
  expect(dialog()).toBeNull();
  expect(button("New channel")).toBeDefined();
});
