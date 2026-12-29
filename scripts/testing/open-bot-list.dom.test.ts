// @vitest-environment happy-dom
// The step every screen test takes before it clicks in the bot list. Answering while the list still widens sends the
// next click beside the button it aimed at, with no error: the menu just never opens (2026-12-29-09).
import { afterEach, expect, it } from "vitest";
import { OPEN_BOT_LIST } from "./studio-page.ts";

const run = () => new Function(`return ${OPEN_BOT_LIST}`)() as boolean | Promise<boolean>;
/** The rail's button and the list it widens, which moves until `stop`. */
function page({ expanded = "false", opens = true } = {}) {
  document.body.innerHTML = `<button data-rail="list" aria-expanded="${expanded}"></button><aside data-sidebar></aside>`;
  const button = document.querySelector("button")!, list = document.querySelector("aside")!;
  let stop = () => {}, clicks = 0, moving = expanded === "true";
  const finished = new Promise<void>((resolve) => { stop = () => { moving = false; resolve(); }; });
  button.addEventListener("click", () => { clicks++; if (opens) { moving = true; button.setAttribute("aria-expanded", "true"); } });
  list.getAnimations = () => (moving ? [{ finished }] : []) as never;
  return { stop: () => stop(), clicks: () => clicks };
}
const answered = async (answer: ReturnType<typeof run>) => { let done = false; void Promise.resolve(answer).then(() => { done = true; }); await new Promise((later) => setTimeout(later, 120)); return done; };
afterEach(() => { document.body.innerHTML = ""; });

it("opens the list and answers only once it has stopped widening", async () => {
  const { stop, clicks } = page(), answer = run();
  expect(await answered(answer)).toBe(false);
  stop();
  expect(await answer).toBe(true);
  expect(clicks()).toBe(1);
});

it("a list already open, and still widening, is waited for and never folded", async () => {
  const { stop, clicks } = page({ expanded: "true" }), answer = run();
  expect(await answered(answer)).toBe(false);
  stop();
  expect(await answer).toBe(true);
  expect(clicks()).toBe(0);
});

it("says no while there is no list to open, or it did not open, so that it is asked again", async () => {
  expect(await run()).toBe(false);
  page({ opens: false });
  expect(await run()).toBe(false);
});
