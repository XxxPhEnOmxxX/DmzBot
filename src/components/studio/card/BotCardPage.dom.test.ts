// @vitest-environment happy-dom
// The card of a bot as a whole page on a phone (2026-12-27-87, T14): what is open on the map is what the page shows, a
// family is a line of the page that opens in place, and back closes one level at a time.
import { createElement as h } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { nodeId, type StudioView } from "../../../../shared/studio";
import { setLocale } from "@/lib/i18n";
import { phoneLayerBack, phoneLayerCount } from "@/lib/phone-layers";
import { createStudioConfig, useOpenNode, type StudioConfig } from "../open/studio-config";

const card = vi.hoisted(() => ({ config: undefined as unknown }));
vi.mock("./card-hold", () => ({ useCard: () => ({ node: "bot:led", config: card.config, who: { edits: false } }) }));

import { BotCardPage } from "./BotCardPage";
import { FamiliesLine } from "./FamiliesLine";

const NODE = nodeId("bot", "led");
function Probe() {
  const hold = useOpenNode();
  return h("div", { "data-card-row": "voice" }, h("button", { type: "button", "data-probe": hold.config === card.config, "data-slot": hold.slot?.dataset.botPageSlot !== undefined }, "Edit voice"));
}
const view = {
  nodes: [{ id: NODE, kind: "bot", name: "Ledger", can: [] }], links: [], places: [],
  items: [["mcp", "stock"], ["memory", "notes.md"]].map(([family, name]) => ({ id: `${family}:${name}`, holder: NODE, family, name, origin: { kind: "own" }, can: [] })),
} as unknown as StudioView;

let root: Root, container: HTMLDivElement, config: StudioConfig;
const draw = () => flushSync(() => root.render(h(BotCardPage, { view, config, render: ({ what }) => (what === "card" ? h(FamiliesLine, { view }) : h("p", { "data-inside": what }, what)) })));
const $ = (selector: string) => container.querySelector<HTMLElement>(selector);
const press = (element: HTMLElement | null) => flushSync(() => element!.click());
const line = (name: string) => [...container.querySelectorAll<HTMLButtonElement>("[data-card-families] button")].find((one) => one.textContent!.startsWith(name))!;

beforeEach(() => {
  setLocale("en");
  config = createStudioConfig();
  card.config = config;
  container = document.body.appendChild(document.createElement("div"));
  root = createRoot(container);
});
afterEach(() => { flushSync(() => root.unmount()); document.body.innerHTML = ""; });

describe("the page of a bot on a phone", () => {
  it("is not there with nothing open", () => {
    draw();
    expect($("[data-bot-page]")).toBeNull();
  });

  it("shows the card of what is open, under the bot's name", () => {
    config.nodes.open(NODE, "card");
    draw();
    expect($("[data-bot-page]")!.querySelector("h2")!.textContent).toBe("Ledger");
    expect(line("Tools").getAttribute("aria-expanded")).toBe("false");
    expect($("[data-bot-page-back]")!.getAttribute("aria-label")).toBe("Back");
  });

  it("opens one family at a time in the page itself, and the same line closes it", () => {
    config.nodes.open(NODE, "card");
    draw();
    press(line("Tools"));
    expect($("[data-inside]")!.dataset.inside).toBe("tools");
    expect(line("Tools").getAttribute("aria-expanded")).toBe("true");
    press(line("Memory"));
    expect([...container.querySelectorAll<HTMLElement>("[data-inside]")].map((one) => one.dataset.inside)).toEqual(["memory"]);
    press(line("Memory"));
    expect($("[data-inside]")).toBeNull();
    expect($("[data-bot-page]")).not.toBeNull();
  });

  it("goes back one level at a time: the family, then the page", () => {
    config.nodes.open(NODE, "tools");
    draw();
    expect($("[data-inside]")!.dataset.inside).toBe("tools");
    press($("[data-bot-page-back]"));
    expect(config.nodes.of(NODE)).toBe("card");
    expect($("[data-inside]")).toBeNull();
    press($("[data-bot-page-back]"));
    expect(config.nodes.of(NODE)).toBeNull();
    expect($("[data-bot-page]")).toBeNull();
  });

  it("gives the blocks what an open node gives them, with the reading card over the whole page", () => {
    config.nodes.open(NODE, "card");
    flushSync(() => root.render(h(BotCardPage, { view, config, render: () => h(Probe) })));
    expect($("[data-probe]")!.dataset).toMatchObject({ probe: "true", slot: "true" });
  });

  it("takes the person to the row a link names", () => {
    config.nodes.open(NODE, "card");
    config.asks.ask(NODE, { open: "card", row: "voice" });
    flushSync(() => root.render(h(BotCardPage, { view, config, render: () => h(Probe) })));
    expect(document.activeElement).toBe($("[data-probe]"));
  });

  it("gives the phone's back one level at a time, and says when the last one is gone", () => {
    const left = vi.fn(), back = () => flushSync(() => phoneLayerBack());
    config.nodes.open(NODE, "tools");
    flushSync(() => root.render(h(BotCardPage, { view, config, onLeft: left, render: () => null })));
    expect(phoneLayerCount()).toBe(2);
    let closed = false;
    flushSync(() => { config.reading.take(() => { closed = true; }); });
    expect(phoneLayerCount()).toBe(3);
    back();
    expect(closed).toBe(true);
    flushSync(() => { config.reading.take(() => {})(); });
    back();
    expect(config.nodes.of(NODE)).toBe("card");
    expect(left).not.toHaveBeenCalled();
    back();
    expect(config.nodes.of(NODE)).toBeNull();
    expect(left).toHaveBeenCalledTimes(1);
    expect(phoneLayerCount()).toBe(0);
  });

  it("shows a channel as a page of its own, which back closes", () => {
    const nodes = [{ id: "channel:tg", kind: "channel", name: "Front desk", can: [] }];
    config.nodes.open("channel:tg", "channel");
    flushSync(() => root.render(h(BotCardPage, { view: { ...view, nodes } as unknown as StudioView, config, render: ({ what }) => h("p", { "data-inside": what }, what) })));
    expect($("[data-bot-page]")!.querySelector("h2")!.textContent).toBe("Front desk");
    expect($("[data-inside]")!.dataset.inside).toBe("channel");
    expect(phoneLayerCount()).toBe(1);
    press($("[data-bot-page-back]"));
    expect(config.nodes.of("channel:tg")).toBeNull();
    expect($("[data-bot-page]")).toBeNull();
  });

  it.each([["unit:buy", "Purchasing"], ["company", "Organization"]])("shows %s as a page of its own, which back closes", (node, name) => {
    const nodes = [{ id: "unit:buy", kind: "unit", name: "Purchasing", can: [] }];
    config.nodes.open(node, "unit");
    flushSync(() => root.render(h(BotCardPage, { view: { ...view, nodes } as unknown as StudioView, config, render: ({ what }) => h("p", { "data-inside": what }, what) })));
    expect($("[data-bot-page]")!.querySelector("h2")!.textContent).toBe(name);
    expect($("[data-inside]")!.dataset.inside).toBe("unit");
    expect(phoneLayerCount()).toBe(1);
    press($("[data-bot-page-back]"));
    expect(config.nodes.of(node)).toBeNull();
    expect($("[data-bot-page]")).toBeNull();
  });

  it("gives the back nothing while the screen is not the one shown", () => {
    config.nodes.open(NODE, "card");
    flushSync(() => root.render(h(BotCardPage, { view, config, shown: false, render: () => null })));
    expect(phoneLayerCount()).toBe(0);
  });

  it("leaves what it covers out of the keyboard and the reader, takes the focus, and gives both back when it closes", () => {
    const beside = document.body.appendChild(document.createElement("button")), toast = document.body.appendChild(document.createElement("p"));
    toast.setAttribute("data-notice-toast", "");
    const opener = container.appendChild(document.createElement("button")), mount = container.appendChild(document.createElement("div"));
    const page = createRoot(mount);
    opener.focus();
    config.nodes.open(NODE, "card");
    flushSync(() => page.render(h(BotCardPage, { view, config, render: () => null })));
    expect(document.activeElement).toBe(mount.querySelector("[data-bot-page-back]"));
    expect([beside.inert, opener.inert, toast.inert, mount.inert, container.inert]).toEqual([true, true, false, false, false]);
    press(mount.querySelector<HTMLElement>("[data-bot-page-back]"));
    expect([beside.inert, opener.inert]).toEqual([false, false]);
    expect(document.activeElement).toBe(opener);
    flushSync(() => page.unmount());
  });

  it("covers nothing while the screen is not the one shown", () => {
    const beside = document.body.appendChild(document.createElement("button"));
    config.nodes.open(NODE, "card");
    flushSync(() => root.render(h(BotCardPage, { view, config, shown: false, render: () => null })));
    expect(beside.inert).toBeFalsy();
  });

  it("is the whole of a person's node, with no card around it, and back closes it", () => {
    const person = nodeId("person", "p_lia");
    config.nodes.open(person, "person");
    flushSync(() => root.render(h(BotCardPage, { view: { ...view, nodes: [{ id: person, kind: "person", name: "Lia Fontes", can: [] }] }, config, render: ({ what }) => h("p", { "data-inside": what }, what) })));
    expect($("[data-bot-page]")!.querySelector("h2")!.textContent).toBe("Lia Fontes");
    expect($("[data-inside]")!.dataset.inside).toBe("person");
    expect($("[data-card-families]")).toBeNull();
    press($("[data-bot-page-back]"));
    expect($("[data-bot-page]")).toBeNull();
  });
});
