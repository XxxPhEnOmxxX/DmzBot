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
