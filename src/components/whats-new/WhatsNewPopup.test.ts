// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";
import type { WhatsNewAction, WhatsNewSlide, WhatsNewView } from "@/lib/whats-new";

const { WhatsNewPopup } = await import("./WhatsNewPopup");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const NEW: WhatsNewView = { slides: ["server", "modelgo", "together"], addKey: true };
const SERVER = "Your own server, no terminal needed", MODELGO = "ModelGo is now in MausBot";

let host: HTMLDivElement, root: Root, opener: HTMLButtonElement;
let steps: Array<[WhatsNewAction, WhatsNewSlide]>;
const props = { report: vi.fn((action: WhatsNewAction, slide: WhatsNewSlide) => void steps.push([action, slide])), onSetUpServer: vi.fn(), onAddKey: vi.fn(), onDone: vi.fn() };
const show = async (view: WhatsNewView = NEW) => { await act(async () => { root.render(createElement(WhatsNewPopup, { view, ...props })); }); };
const dialog = () => host.querySelector<HTMLElement>('[role="dialog"]')!;
const title = () => document.getElementById(dialog().getAttribute("aria-labelledby")!)!.textContent;
const live = () => host.querySelector<HTMLElement>("[data-whats-new-slide]:not([inert])")!;
const button = (name: string) => [...host.querySelectorAll<HTMLButtonElement>("button")]
  .find(item => !item.closest("[inert]") && (item.textContent === name || item.getAttribute("aria-label") === name));
const click = async (name: string) => { const found = button(name); expect(found, name).toBeTruthy(); await act(async () => { found!.click(); }); };
const key = async (name: string, shiftKey = false) => {
  const event = new KeyboardEvent("keydown", { key: name, shiftKey, bubbles: true, cancelable: true });
  await act(async () => { (document.activeElement ?? document.body).dispatchEvent(event); });
  return event;
};
const focused = () => (document.activeElement as HTMLElement).textContent || document.activeElement!.getAttribute("aria-label");
const flush = async () => { for (let i = 0; i < 5; i++) await act(async () => { await Promise.resolve(); }); };

beforeEach(() => {
  setLocale("en"); vi.clearAllMocks(); steps = [];
  opener = document.body.appendChild(document.createElement("button")); opener.textContent = "composer"; opener.focus();
  host = document.body.appendChild(document.createElement("div")); root = createRoot(host);
  (window as { ogb?: unknown }).ogb = { openExternal: vi.fn(async () => true) };
});
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.replaceChildren(); delete (window as { ogb?: unknown }).ogb;
  document.documentElement.style.removeProperty("--code-color-scheme");
  delete document.documentElement.dataset.reducedMotion;
});

describe("the What's new popup", () => {
  it("is a labelled modal dialog that opens at its first slide's title, keeps Tab inside and gives focus back when it goes", async () => {
    await show();
    expect(dialog().getAttribute("aria-modal")).toBe("true");
    expect(title()).toBe(SERVER);
    expect(document.activeElement!.textContent).toBe(SERVER);
    expect(live().getAttribute("aria-label")).toBe("Slide 1 of 3");
    const order: Array<string | null> = [];
    for (let i = 0; i < 8; i++) { expect((await key("Tab")).defaultPrevented).toBe(true); order.push(focused()); }
    expect(order, "the hidden slides' buttons are never reached").toEqual(["Add your own server", "Not now", "Slide 1 of 3", "Slide 2 of 3", "Slide 3 of 3", "Next", "Close", "Add your own server"]);
    await key("Tab", true); expect(focused()).toBe("Close");
    await act(async () => root.render(null));
    expect(document.activeElement).toBe(opener);
  });


  it("the slide on screen plays its loop: muted, looping, inline, the dark one on a dark skin", async () => {
    await show();
    await click("Next");
    const clip = live().querySelector("video")!;
    expect(clip.getAttribute("src")).toMatch(/modelgo-dark\.mp4/);
    expect(clip.getAttribute("poster")).toMatch(/modelgo-dark\.webp/);
    for (const flag of ["autoplay", "loop", "playsinline"]) expect(clip.hasAttribute(flag), flag).toBe(true);
    expect(clip.muted).toBe(true);
    expect(host.querySelectorAll("video"), "only the slide on screen plays").toHaveLength(1);
  });


  it("Next, Back, the dots and the arrow keys move between the slides; each slide is counted seen once, and each move from where it was", async () => {
    await show({ slides: ["server", "modelgo"] });
    expect(steps).toEqual([["seen", "server"]]);
    await click("Next");
    expect(title()).toBe(MODELGO); expect(document.activeElement!.textContent).toBe(MODELGO);
    expect(live().getAttribute("aria-label")).toBe("Slide 2 of 2");
    expect(button("Next"), "no Next on the last slide").toBeUndefined();
    expect(button("Slide 2 of 2")!.getAttribute("aria-current")).toBe("true");
    await click("Back");
    expect(title()).toBe(SERVER);
    expect(button("Back"), "no Back on the first slide").toBeUndefined();
    await click("Slide 2 of 2");
    expect(title()).toBe(MODELGO);
    await key("ArrowLeft"); expect(title()).toBe(SERVER);
    await key("ArrowLeft"); expect(title(), "nothing before the first").toBe(SERVER);
    await key("ArrowRight"); expect(title()).toBe(MODELGO);
    await key("ArrowRight"); expect(title(), "nothing after the last").toBe(MODELGO);
    expect(steps).toEqual([["seen", "server"], ["next", "server"], ["seen", "modelgo"], ["back", "modelgo"], ["next", "server"], ["back", "modelgo"], ["next", "server"]]);
    expect(props.onDone).not.toHaveBeenCalled();
  });


  it("a browser that won't open keeps it up and says so", async () => {
    vi.mocked(window.ogb!.openExternal!).mockRejectedValueOnce(new Error("no browser"));
    await show();
    await click("Next");
    await click("Get a ModelGo key"); await flush();
    expect(props.onDone).not.toHaveBeenCalled();
    expect(live().textContent).toContain("Could not open your browser. Please try again.");
  });


  it("Not now, the X, Escape and a click outside end it, each counted on the slide it was on; a click inside does not", async () => {
    await show();
    await click("Next");
    await click("Not now");
    expect(steps.at(-1)).toEqual(["not_now", "modelgo"]);
    for (const how of ["Close", "Escape", "outside", "inside"] as const) {
      vi.clearAllMocks(); steps = []; await act(async () => root.render(null)); await show();
      if (how === "Escape") expect((await key("Escape")).defaultPrevented).toBe(true);
      else if (how === "outside") await act(async () => { host.firstElementChild!.dispatchEvent(new MouseEvent("mousedown", { bubbles: true })); });
      else if (how === "inside") await act(async () => { dialog().dispatchEvent(new MouseEvent("mousedown", { bubbles: true })); });
      else await click(how);
      if (how === "inside") { expect(props.onDone, how).not.toHaveBeenCalled(); continue; }
      expect(props.onDone, how).toHaveBeenCalledOnce(); expect(steps.at(-1), how).toEqual(["close", "server"]);
    }
  });

  it("an Escape or an arrow key meant for something else leaves it alone", async () => {
    await show();
    const other = document.body.appendChild(document.createElement("input"));
    other.focus();
    expect((await key("Escape")).defaultPrevented).toBe(false);
    await key("ArrowRight");
    expect(title()).toBe(SERVER); expect(props.onDone).not.toHaveBeenCalled();
  });

  it("Your own server: what it is and where, by Settings' own names, its loop in either skin, and a button that opens it", async () => {
    await show(NEW);
    const slide = live();
    expect(title()).toBe(SERVER); expect(live().getAttribute("aria-label")).toBe("Slide 1 of 3");
    expect(slide.textContent).toContain("Pick a Mac or Linux machine you can sign in to with SSH, like a Mac mini at home or one you rent. MausBot installs itself there and stays connected. It's in Settings → Devices → Add a device → Your own server.");
    const clip = slide.querySelector("video")!;
    expect(clip.getAttribute("src")).toMatch(/server-dark\.mp4/); expect(clip.getAttribute("poster")).toMatch(/server-dark\.webp/);
    expect(clip.getAttribute("aria-label")).toBe("Settings, Devices, Add your own server: a machine is picked, each step checks off, and it's ready.");
    expect(button("Not now"), "a slide with a button of its own has Not now").toBeTruthy();
    await click("Add your own server");
    expect(props.onSetUpServer).toHaveBeenCalledOnce(); expect(props.onDone).toHaveBeenCalledOnce(); expect(steps.at(-1)).toEqual(["set_up_server", "server"]);

    await act(async () => root.render(null));
    document.documentElement.style.setProperty("--code-color-scheme", "light");
    await show(NEW);
    expect(live().querySelector("video")!.getAttribute("src")).toMatch(/server-light\.mp4/);
    await act(async () => root.render(null));
    document.documentElement.dataset.reducedMotion = "true";
    await show(NEW);
    expect(host.querySelector("video")).toBeNull();
    expect(live().querySelector("img")!.getAttribute("src"), "the still shows it set up").toMatch(/server-light\.webp/);
  });

  it("the sponsor's slide: its words and Sponsor, its loop, Get a ModelGo key and Add key where this person may save one", async () => {
    await show(NEW);
    await click("Next");
    const slide = live();
    expect(title()).toBe(MODELGO);
    expect(slide.textContent).toContain("One API key, every model.");
    expect(slide.querySelector("[data-modelgo-sponsor]")!.textContent).toBe("Sponsor");
    expect(slide.querySelector("video")!.getAttribute("src")).toMatch(/modelgo-dark\.mp4/);
    expect([...slide.querySelectorAll("button")].map(item => item.textContent)).toEqual(["Get a ModelGo key", "Add key"]);
    await click("Add key");
    expect(props.onAddKey).toHaveBeenCalledOnce(); expect(props.onDone).toHaveBeenCalledOnce(); expect(steps.at(-1)).toEqual(["add_key", "modelgo"]);

    vi.clearAllMocks(); await act(async () => root.render(null)); await show({ ...NEW, addKey: false }); await click("Next");
    expect([...live().querySelectorAll("button")].map(item => item.textContent), "someone who can't save a key here").toEqual(["Get a ModelGo key"]);
    await click("Get a ModelGo key"); await flush();
    expect(window.ogb!.openExternal).toHaveBeenCalledWith(expect.stringMatching(/^https:\/\//));
    expect(steps.at(-1)).toEqual(["get_key", "modelgo"]);
  });

  it("the last slide, the notice of the bots together, only tells: no Not now, and Got it ends it", async () => {
    await show(NEW);
    for (let i = 0; i < 2; i++) await click("Next");
    expect(live().getAttribute("data-whats-new-slide")).toBe("together");
    expect(button("Not now")).toBeUndefined();
    await click("Got it");
    expect(props.onDone).toHaveBeenCalledOnce(); expect(steps.at(-1)).toEqual(["got_it", "together"]);
    expect(props.onSetUpServer).not.toHaveBeenCalled();
  });

});
