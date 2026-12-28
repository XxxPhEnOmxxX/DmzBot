// @vitest-environment happy-dom
import { createElement as h } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { usePickMany } from "./use-pick-many";

const toggled = vi.fn(), plain = vi.fn(), menu = vi.fn();
function Map() {
  const node = (key: string, selectable = true) => h("div", { key, "data-studio-node": "", "data-key": key, role: "treeitem", "aria-selected": selectable ? false : undefined, "aria-expanded": false, onContextMenu: menu },
    h("button", { id: key, onClick: () => plain(key) }), h("button", { id: `${key}-branch`, "aria-expanded": false, onClick: () => plain(`${key}-branch`) }), h("button", { id: `${key}-more`, "aria-haspopup": "menu", onClick: () => plain(`${key}-more`) }));
  return h("div", { ...usePickMany(toggled) }, node("rev"), node("fix"), node("memory", false), h("div", { id: "ground", onClick: () => plain("ground") }));
}
let container: HTMLDivElement, root: Root;
const at = (id: string) => container.querySelector(`#${id}`)!;
const pointer = (type: string, id: string, more: PointerEventInit = {}) => flushSync(() => { at(id).dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 1, pointerType: "mouse", isPrimary: true, button: 0, clientX: 100, clientY: 100, ...more })); });
const click = (id: string, more: MouseEventInit = {}) => { let left = true; flushSync(() => { left = at(id).dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, detail: 1, ...more })); }); return left; };
const finger = { pointerType: "touch" };

beforeEach(() => {
  vi.useFakeTimers();
  for (const mock of [toggled, plain, menu]) mock.mockReset();
  container = document.body.appendChild(document.createElement("div"));
  root = createRoot(container);
  flushSync(() => root.render(h(Map)));
});
afterEach(() => { root.unmount(); container.remove(); vi.useRealTimers(); });

describe("with the mouse", () => {
  it("Shift, Ctrl and the command key add and take away, and a plain click is the node's own", () => {
    for (const more of [{ shiftKey: true }, { ctrlKey: true }, { metaKey: true }]) { pointer("pointerdown", "rev"); click("rev", more); }
    expect(toggled.mock.calls).toEqual([["rev"], ["rev"], ["rev"]]);
    expect(plain).not.toHaveBeenCalled();
    pointer("pointerdown", "rev"); click("rev");
    expect(plain.mock.calls).toEqual([["rev"]]);
    expect(toggled).toHaveBeenCalledTimes(3);
  });

  it("leaves the buttons of a node, what cannot be selected and the ground to themselves", () => {
    for (const id of ["rev-branch", "rev-more", "memory", "ground"]) click(id, { shiftKey: true });
    expect(plain.mock.calls.flat()).toEqual(["rev-branch", "rev-more", "memory", "ground"]);
    expect(toggled).not.toHaveBeenCalled();
  });

  it("does not take the end of a drag for a click", () => {
    pointer("pointerdown", "rev"); pointer("pointermove", "rev", { clientX: 140 }); pointer("pointerup", "rev");
    click("rev", { shiftKey: true });
    expect(toggled).not.toHaveBeenCalled();
  });

  it("does nothing by holding, and leaves the right button its menu", () => {
    pointer("pointerdown", "rev"); vi.advanceTimersByTime(2_000);
    pointer("contextmenu", "rev");
    expect(toggled).not.toHaveBeenCalled();
    expect(menu).toHaveBeenCalledTimes(1);
  });
});

describe("with a finger", () => {
  it("a long press adds or takes away, and neither the click nor the menu that follows does anything", () => {
    pointer("pointerdown", "rev", finger); vi.advanceTimersByTime(400);
    expect(toggled).not.toHaveBeenCalled();
    vi.advanceTimersByTime(200);
    expect(toggled.mock.calls).toEqual([["rev"]]);
    pointer("contextmenu", "rev"); pointer("pointerup", "rev", finger);
    expect(click("rev")).toBe(false);
    expect([plain.mock.calls, menu.mock.calls]).toEqual([[], []]);
    pointer("pointerdown", "fix", finger); pointer("pointerup", "fix", finger); click("fix");
    expect(plain.mock.calls, "the next tap is a tap").toEqual([["fix"]]);
  });

  it("a menu the system opens before the press is long enough is held back too", () => {
    pointer("pointerdown", "rev", finger); vi.advanceTimersByTime(300); pointer("contextmenu", "rev"); vi.advanceTimersByTime(300);
    expect(menu).not.toHaveBeenCalled();
    expect(toggled).toHaveBeenCalledTimes(1);
  });

  it("moving the map, a second finger, letting go and leaving the page are no long press", () => {
    pointer("pointerdown", "rev", finger); pointer("pointermove", "rev", { ...finger, clientY: 120 }); vi.advanceTimersByTime(1_000);
    pointer("pointerup", "rev", finger);
    pointer("pointerdown", "rev", finger); pointer("pointerdown", "fix", { ...finger, pointerId: 2, isPrimary: false }); vi.advanceTimersByTime(1_000);
    pointer("pointerup", "fix", { ...finger, pointerId: 2 }); pointer("pointerup", "rev", finger);
    pointer("pointerdown", "rev", finger); pointer("pointercancel", "rev", finger); vi.advanceTimersByTime(1_000);
    pointer("pointerdown", "memory", finger); vi.advanceTimersByTime(1_000); pointer("pointerup", "memory", finger);
    pointer("pointerdown", "rev", finger); root.unmount(); vi.advanceTimersByTime(1_000);
    expect(toggled).not.toHaveBeenCalled();
    root = createRoot(container);
  });
});
