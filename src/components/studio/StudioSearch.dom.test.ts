// @vitest-environment happy-dom
import { createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { flushSync } from "react-dom";
import { afterEach, beforeEach, expect, it, vi, type Mock } from "vitest";
import { setLocale } from "@/lib/i18n";
import { studioFixture } from "@/lib/studio/fixtures";
import { buildTree } from "@/lib/studio/tree";
import { StudioSearch } from "./StudioSearch";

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
