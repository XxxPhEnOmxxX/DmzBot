import { expect } from "vitest";

import type { HeadlessPage } from "./headless-chrome.ts";

/** Scripts for a test page that has the Studio open. Each answers a boolean, so that a test can poll it. */

/** The node of an id of the Studio, "company", `unit:<id>` or `bot:<id>`. */
export const studioNode = (id: string): string =>
  id === "company" ? '[data-studio-node][data-kind="company"]' : `[data-studio-node][data-key$="/${id}"]`;

const pressed = (selector: string) => `(() => { const one = document.querySelector(${JSON.stringify(selector)}); one?.click(); return Boolean(one); })()`;
/** Reloads the page. The one that goes away no longer counts as showing the Studio. */
export const RELOAD_STUDIO = "window.leavingStudio = true; location.reload(); true";
export const STUDIO_SHOWN = "!window.leavingStudio && Boolean(document.querySelector('[data-studio-canvas] [data-studio-node]'))";
export const studioLook = (look: "structure" | "resources" | "links" | "activity"): string => pressed(`[data-studio-look="${look}"]`);
export const studioPress = (label: string): string => pressed(`[data-studio-page] button[aria-label=${JSON.stringify(label)}]`);

/** Opens a node's menu, as the menu key does: with the focus on it. */
export const studioMenu = (id: string): string => `(() => {
  const node = document.querySelector(${JSON.stringify(studioNode(id))});
  if (!node) return false;
  node.focus();
  node.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
  return true;
})()`;
export const studioMenuItem = (label: string): string => `(() => {
  const item = [...document.querySelectorAll("[role=menu] [role=menuitem]")].find((one) => one.textContent.trim() === ${JSON.stringify(label)});
  item?.click();
  return Boolean(item);
})()`;

/** Opens the bot list, which starts closed: beside the page on a wide window; on a phone from the corner's button, which
 * first goes back to the Studio. True once it is open and has stopped widening: until then its buttons move, and a click
 * aimed at one of them lands beside it. Ask again while it answers false. */
export const OPEN_BOT_LIST = `(async () => {
  const corner = document.querySelector("[data-phone-corner]"), rail = document.querySelector('[data-rail="list"]');
  const button = corner && getComputedStyle(corner).display !== "none" ? corner : rail;
  const open = () => button?.getAttribute("aria-expanded") === "true";
  if (!open()) button?.click();
  await new Promise((drawn) => requestAnimationFrame(() => requestAnimationFrame(drawn)));
  await Promise.all((document.querySelector("[data-sidebar]")?.getAnimations() ?? []).map((one) => one.finished.catch(() => {})));
  return open();
})()`;

export interface Point { x: number; y: number }

/** The browser's own mouse on a page: a click lands only where the element itself is what the pointer would touch. */
export function studioMouse({ send, evaluate }: Pick<HeadlessPage, "send" | "evaluate">) {
  /** The middle of an element once it stops moving. */
  const middle = async (selector: string): Promise<Point> => {
    let last = "", point: Point | null = null;
    await expect.poll(async () => {
      point = await evaluate(`(() => {
        const element = document.querySelector(${JSON.stringify(selector)}), rect = element?.getBoundingClientRect();
        if (!rect) return null;
        const x = rect.left + rect.width / 2, y = rect.top + rect.height / 2;
        return element.contains(document.elementFromPoint(x, y)) ? { x, y } : null;
      })()`);
      const now = JSON.stringify(point), same = point !== null && now === last;
      last = now;
      return same;
    }, { timeout: 15_000, interval: 120, message: `${selector} in reach of the pointer` }).toBe(true);
    return point!;
  };
  const mouse = (type: string, { x, y }: Point, more: object = {}) => send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1, ...more });
  const click = async (selector: string, more: object = {}) => {
    const at = await middle(selector);
    await mouse("mousePressed", at, { buttons: 1, ...more });
    await mouse("mouseReleased", at, { buttons: 0, ...more });
  };
  return { middle, mouse, click };
}
