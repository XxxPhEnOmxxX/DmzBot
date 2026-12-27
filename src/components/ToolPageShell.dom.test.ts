// @vitest-environment happy-dom
// On a phone the corner's button goes back; a page's own arrow shows wherever that button would not do the same.
import { createElement as h } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ToolPageHeader, useBackFocus } from "./ToolPageShell";

let host: HTMLDivElement, root: Root;
function Page({ leavesPage }: { leavesPage?: boolean }) {
  const back = useBackFocus();
  return h(ToolPageHeader, { backLabel: "Back", onBack: () => {}, backRef: back, leavesPage, children: h("h1", null, "Automations") });
}
/** A window `width` pixels wide in a browser whose text is `rem` pixels. */
const open = (width: number, { rem = 16, leavesPage = true, listOpen = false } = {}) => {
  vi.stubGlobal("matchMedia", (query: string) => {
    const [, sign, size, unit] = /(max-width:|width <) ?([\d.]+)(px|rem)/.exec(query)!;
    const limit = Number(size) * (unit === "rem" ? rem : 1);
    return { matches: sign === "width <" ? width < limit : width <= limit, addEventListener() {}, removeEventListener() {} };
  });
  flushSync(() => root.render([h("button", { key: "corner", "data-phone-corner": true, "aria-expanded": listOpen || undefined }), h(Page, { key: "page", leavesPage })]));
};
const arrow = () => host.querySelector("header button[aria-label=Back]");

beforeEach(() => { host = document.body.appendChild(document.createElement("div")); root = createRoot(host); });
afterEach(() => { flushSync(() => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

it("leaves going back to the corner's button on a phone, and puts the focus on it", () => {
  open(390);
  expect(arrow()).toBeNull();
  expect(document.activeElement).toBe(host.querySelector("[data-phone-corner]"));
});

it("leaves the focus with the bot list while that covers the page", () => {
  open(390, { listOpen: true });
  expect(document.activeElement).toBe(document.body);
});

// The corner's button shows below 48rem and goes back up to 767.98px: the arrow stays unless both hold.
it.each([[767.98, 16], [768, 16], [1280, 16], [700, 12], [800, 20]])("has one way back at %d px with text of %d px", (width, rem) => {
  open(width, { rem });
  const corner = width < 48 * rem && width <= 767.98;
  expect(arrow() === null).toBe(corner);
  expect(document.activeElement).toBe(corner ? host.querySelector("[data-phone-corner]") : arrow());
});

it("keeps the arrow of a page inside another, which the corner's button would leave altogether", () => {
  open(390, { leavesPage: false });
  expect(arrow()).not.toBeNull();
  expect(host.querySelector("header")!.className).toContain("pl-14 md:pl-4");
});
