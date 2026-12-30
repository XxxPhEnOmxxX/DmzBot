// @vitest-environment happy-dom
import { createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { flushSync } from "react-dom";
import { afterEach, beforeEach, expect, it, vi, type Mock } from "vitest";
import { setLocale } from "@/lib/i18n";
import { studioFixture } from "@/lib/studio/fixtures";
import { buildTree } from "@/lib/studio/tree";
import type { Asker } from "@/lib/studio/config/find-setting";
import type { ConfigTarget } from "@/lib/studio/config/targets";
import type { Bot } from "@/state/store";
import { StudioSearch } from "./StudioSearch";

const known = vi.hoisted(() => ({ asker: null as unknown, loads: [] as boolean[] }));
vi.mock("./card/use-asker", () => ({ useAsker: () => known.asker }));
vi.mock("../bot-settings/useBotApps", () => ({ useBotApps: (_bot: unknown, load: boolean) => { known.loads.push(load); return { apps: [] }; } }));

const tree = buildTree(studioFixture(300));
let container: HTMLDivElement, root: Root, found: Mock<(key: string) => void>;
const input = () => container.querySelector("input")!;
const options = () => [...container.querySelectorAll<HTMLElement>("[role=option]")];
const current = () => options().findIndex((option) => option.getAttribute("aria-selected") === "true");
function type(text: string) {
  flushSync(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input(), text);
    input().dispatchEvent(new Event("input", { bubbles: true }));
  });
}
function press(key: string, more: KeyboardEventInit = {}) {
  const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...more });
  flushSync(() => { input().dispatchEvent(event); });
  return event;
}
beforeEach(() => {
  setLocale("en");
  found = vi.fn();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  flushSync(() => root.render(createElement(StudioSearch, { tree, onFind: found })));
  flushSync(() => input().focus());
});
afterEach(() => { flushSync(() => root.unmount()); container.remove(); });

it("finds by name without accents, and says where each place is", () => {
  expect(options()).toHaveLength(0);
  type("manutencao");
  expect(options()[0]!.textContent).toContain("Manutenção");
  type("Rui Teles");
  expect(options().slice(0, 2).map((option) => option.textContent)).toEqual(["Rui TelesContas a pagar", "Rui TelesEngenharia"]);
  expect(input().getAttribute("aria-expanded")).toBe("true");
  expect(document.getElementById(input().getAttribute("aria-activedescendant")!)).toBe(options()[0]);
});

it("goes to the one chosen, by key or by click, and clears itself", () => {
  type("rui teles");
  const place = (index: number) => tree.places.get("person:p0")![index];
  press("ArrowDown");
  expect(current()).toBe(1);
  press("ArrowUp");
  press("Enter");
  expect(found).toHaveBeenLastCalledWith(place(0));
  expect(input().value).toBe("");
  type("rui teles");
  flushSync(() => { options()[1]!.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true })); options()[1]!.click(); });
  expect(found).toHaveBeenLastCalledWith(place(1));
  expect(found).toHaveBeenCalledTimes(2);
});

it("says when nothing has that name, and when there is more than it lists", () => {
  type("zebra");
  expect(container.querySelector("[role=status]")!.textContent).toBe("Nothing on the map has that name");
  expect(press("Enter").defaultPrevented).toBe(true);
  expect(found).not.toHaveBeenCalled();
  type("o");
  expect(options()).toHaveLength(20);
  expect(container.textContent).toMatch(/\d+ more\. Keep typing/);
});

it("keeps Escape while it has something to close, and Enter while a word is being composed", () => {
  type("rui");
  press("Enter", { isComposing: true });
  expect(found).not.toHaveBeenCalled();
  expect(press("Escape").defaultPrevented).toBe(true);
  expect(input().value).toBe("");
  expect(press("Escape").defaultPrevented).toBe(false);
});

it("lets +, - and 0 be typed", () => {
  for (const key of ["+", "-", "0"]) expect(press(key).defaultPrevented).toBe(false);
});

const ASKER: Asker = { edits: true, setsUp: true, talks: true, advanced: true, shared: true, operators: true, can: () => true, apps: [{ slug: "gmail", label: "Gmail" }] };
const BOT = { id: "led", name: "Ledger" } as Bot;
function withBot(asker: Asker = ASKER) {
  known.asker = asker; known.loads = [];
  const went = vi.fn<(bot: string, target: ConfigTarget) => void>();
  flushSync(() => root.render(createElement(StudioSearch, { tree, onFind: found, bot: BOT, onSetting: went })));
  return went;
}

it("finds a setting of the bot in focus, says whose it is, and goes there", () => {
  const went = withBot();
  expect(known.loads.some(Boolean)).toBe(false);
  type("voice");
  expect(known.loads.at(-1)).toBe(true);
  expect(options()[0]!.textContent).toBe("VoiceSetting of Ledger");
  press("Enter");
  expect(went).toHaveBeenCalledExactlyOnceWith("led", { open: "card", row: "voice" });
  expect(found).not.toHaveBeenCalled();
  expect(input().value).toBe("");
  type("gmail");
  flushSync(() => options()[0]!.click());
  expect(went).toHaveBeenLastCalledWith("led", { open: "tools", row: "gmail" });
});

it("still finds the places, after the few settings that answer", () => {
  withBot();
  type("a");
  const all = options().map((option) => option.textContent!), settings = all.filter((text) => text.endsWith("Setting of Ledger"));
  expect(settings).toHaveLength(5);
  expect(all.slice(0, 5)).toEqual(settings);
  expect(all).toHaveLength(20);
});

it("finds no setting this person is not shown, nor any with no bot in focus", () => {
  withBot({ ...ASKER, edits: false, setsUp: false, can: () => false });
  type("instructions");
  expect(options()).toHaveLength(0);
  withBot();
  type("");
  type("instructions");
  expect(options()).toHaveLength(1);
  flushSync(() => root.render(createElement(StudioSearch, { tree, onFind: found, bot: { ...BOT, id: "law" }, onSetting: vi.fn() })));
  expect(options()).toHaveLength(0);
  flushSync(() => root.render(createElement(StudioSearch, { tree, onFind: found })));
  expect(options()).toHaveLength(0);
});

it("finds no notes of one's own for a bot whose memory is off", () => {
  known.asker = ASKER;
  const found = vi.fn();
  for (const [memoryEnabled, listed] of [[true, true], [false, false]] as const) {
    flushSync(() => root.render(createElement(StudioSearch, { key: String(memoryEnabled), tree, onFind: found, bot: { ...BOT, memoryEnabled }, onSetting: vi.fn() })));
    type("about me");
    expect(options().some((option) => option.textContent!.includes("Your notes about this bot"))).toBe(listed);
  }
});
