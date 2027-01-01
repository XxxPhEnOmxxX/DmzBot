// @vitest-environment happy-dom
import { createElement, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { flushSync } from "react-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { StudioItem, StudioLink, StudioNode, StudioView } from "../../../shared/studio";
import { setLocale } from "@/lib/i18n";
import { setAdvancedMode, useAdvancedMode } from "@/lib/interface-mode";
import { createCamera, type Camera } from "@/lib/studio/camera";
import type { StudioLook } from "@/lib/studio/detail";
import type { Handed } from "@/lib/studio/lines";
import type { OpenedChoice } from "@/lib/studio/opened";
import { buildTree } from "@/lib/studio/tree";
import type { BotShow } from "./BotNode";
import { StudioTopBar } from "./StudioTopBar";
import { StudioTreeView } from "./StudioTreeView";
import { useEscapeLayers } from "./use-escape-layers";
import { useStudioFocus } from "./use-studio-focus";
import type { StudioTarget } from "./use-tree-keys";

const node = (id: string, name: string, more: Partial<StudioNode> = {}): StudioNode => ({ id, kind: id.split(":")[0]!, name, can: [], ...more });
const item = (holder: string, family: string, name: string): StudioItem => ({ id: `${holder}/${family}/${name}`, holder, family, name, meaning: "assigned", origin: { kind: "own" }, can: [] });
const link = (id: string, from: string, to: string, state = "active"): StudioLink => ({ id, from, to, kind: "agent", state, can: [] });
const view: StudioView = {
  version: "1", root: "company", unavailable: [],
  nodes: [node("company", "Aurora"), node("unit:pay", "Contas a pagar"), node("unit:lab", "Ensaios"), node("bot:led", "Conciliador"), node("bot:rev", "Revisora"), node("bot:sec", "Reservado", { items: "withheld" }), node("bot:fix", "Amostras"), node("person:rui", "Rui Teles")],
  places: [{ node: "unit:pay", parent: "company", side: "left" }, { node: "unit:lab", parent: "company", side: "right" }, ...["bot:led", "bot:rev", "bot:sec", "person:rui"].map((id) => ({ node: id, parent: "unit:pay" })), { node: "bot:fix", parent: "unit:lab" }],
  items: [item("bot:led", "mcp", "Planilha"), item("bot:led", "mcp", "Banco"), item("bot:led", "routine", "Fechamento")],
  links: [link("l1", "bot:led", "bot:fix"), link("l2", "bot:rev", "bot:fix", "paused"), link("l3", "bot:fix", "bot:led")],
};
const tree = buildTree(view);
const PAY = "company/unit:pay", LAB = "company/unit:lab", LED = `${PAY}/bot:led`, REV = `${PAY}/bot:rev`, SEC = `${PAY}/bot:sec`, FIX = `${LAB}/bot:fix`;

let container: HTMLDivElement, root: Root, camera: Camera, bots: ReadonlyMap<string, BotShow>, work: readonly Handed[], went: StudioTarget[];
const NONE: never[] = [], happenings = { get: () => NONE, subscribe: () => () => {} };
const elementRect = HTMLElement.prototype.getBoundingClientRect;

function Page({ first, start }: { first: StudioLook; start: OpenedChoice }) {
  const [look, setLook] = useState(first), [choice, setChoice] = useState(start), advanced = useAdvancedMode();
  const { focus, chosen, point, select, toggle, preview, selection } = useStudioFocus(tree);
  useEscapeLayers({ preview, selection });
  return createElement("div", null,
    createElement(StudioTopBar, { tree, look, onLook: setLook, advanced, focus, bots, links: view.links, work, choice, onChoice: setChoice, onSelect: select, onGo: (to: StudioTarget) => { went.push(to); } }),
    createElement(StudioTreeView, { view, camera, look, bots, happenings, work, focus, chosen, onPoint: point, choice, onChoice: setChoice, onChoose: ({ key }) => select(key), onSelect: ({ key }, adds) => (adds ? toggle : select)(key), onOpen() {}, onRetry() {}, onBackgroundClick: () => select(null) }));
}
const show = (first: StudioLook = "structure", start: OpenedChoice = new Map()) => flushSync(() => root.render(createElement(Page, { key: Math.random(), first, start })));
const one = (key: string) => container.querySelector<HTMLElement>(`[data-key="${key}"]`)!;
const over = (key: string | null, more: PointerEventInit = {}) => {
  flushSync(() => { (key === null ? container.querySelector("[data-studio-canvas]")! : one(key).querySelector("button")!).dispatchEvent(new PointerEvent("pointerover", { bubbles: true, pointerType: "mouse", ...more })); });
  flushSync(() => vi.advanceTimersByTime(200));
};
const faded = () => [...container.querySelectorAll<HTMLElement>("[data-studio-node][data-dim]")].map(({ dataset }) => dataset.key);
const lines = () => [...container.querySelectorAll<SVGElement>("[data-studio-link]")].map((line) => line.getAttribute("data-studio-link"));
const click = (element: Element | null | undefined) => flushSync(() => (element as HTMLElement).click());
const button = (name: string) => [...container.querySelectorAll<HTMLButtonElement>("button")].find((found) => (found.getAttribute("aria-label") ?? found.textContent) === name);
const escape = () => flushSync(() => { document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })); });
const way = () => [...container.querySelectorAll("[data-studio-path] button")].map((part) => part.textContent);

beforeEach(() => {
  vi.useFakeTimers();
  setLocale("en");
  setAdvancedMode(true);
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement) { return this.matches("[data-studio-canvas]") ? new DOMRect(0, 0, 4000, 2000) : elementRect.call(this); };
  camera = createCamera({ x: 2000, y: 1000, scale: 1 });
  bots = new Map();
  work = [];
  went = [];
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => {
  flushSync(() => root.unmount());
  container.remove();
  HTMLElement.prototype.getBoundingClientRect = elementRect;
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("the node looked at", () => {
  it("keeps its way, its branch and whom it is linked to, and the rest fades without leaving the page", () => {
    show();
    expect(faded()).toEqual([]);
    over(LED);
    expect(faded().sort()).toEqual([LAB, REV, SEC, `${PAY}/person:rui`].sort());
    for (const key of faded()) {
      expect(one(key!).closest("[aria-hidden=true], [inert]")).toBeNull();
      expect(one(key!).querySelector("button")!.disabled).toBe(false);
    }
    over(null);
    expect(faded()).toEqual([]);
  });

  it("does not flash while the pointer only passes, nor when it drags the map or is a finger", () => {
    show();
    flushSync(() => { one(LED).querySelector("button")!.dispatchEvent(new PointerEvent("pointerover", { bubbles: true, pointerType: "mouse" })); });
    flushSync(() => vi.advanceTimersByTime(80));
    expect(faded()).toEqual([]);
    over(null);
    over(LED, { buttons: 1 });
    expect(faded()).toEqual([]);
    over(LED, { pointerType: "touch" });
    expect(faded()).toEqual([]);
  });

  it("stays while it is selected, and Escape closes the preview before the selection", () => {
    show();
    click(one(LED).querySelector("button"));
    over(null);
    expect(faded()).toContain(REV);
    expect(one(LED).getAttribute("aria-selected")).toBe("true");
    expect(one(REV).getAttribute("aria-selected")).toBe("false");
    over(REV);
    expect(way()).toEqual(["Aurora", "Contas a pagar", "Revisora"]);
    escape();
    expect(way()).toEqual(["Aurora", "Contas a pagar", "Conciliador"]);
    escape();
    expect(way()).toEqual([]);
    expect(faded()).toEqual([]);
  });

  it("is let go by a click on the background", () => {
    show();
    click(one(LED).querySelector("button"));
    click(container.querySelector("[data-studio-canvas]"));
    expect(faded()).toEqual([]);
  });

  it("follows the keyboard", () => {
    show();
    flushSync(() => { one("company").focus(); });
    flushSync(() => vi.advanceTimersByTime(200));
    expect(way()).toEqual(["Aurora"]);
  });

  it("tells what a closed bot has, by kind, in Simple too", () => {
    show();
    over(LED);
    const peek = () => container.querySelector<HTMLElement>("[data-studio-peek]");
    expect([...peek()!.children].map((part) => part.textContent)).toEqual(["Tools2", "Routines1"]);
    expect(one(LED).getAttribute("aria-describedby")).toBe(peek()!.id);
    over(SEC);
    expect(peek()!.textContent).toBe("You can't see this bot's resources");
    over(REV);
    expect(peek()).toBeNull();
    setAdvancedMode(false);
    show();
    over(LED);
    expect(peek()!.textContent).toBe("Tools2Routines1");
    setAdvancedMode(true);
    show("resources");
    over(LED);
    expect(peek()).toBeNull();
  });
});

describe("the way at the top", () => {
  it("goes to each part of it", () => {
    show();
    click(one(LED).querySelector("button"));
    const parts = [...container.querySelectorAll<HTMLButtonElement>("[data-studio-path] button")];
    expect(parts.at(-1)!.getAttribute("aria-current")).toBe("true");
    click(parts[1]);
    expect(went).toEqual([{ key: PAY }]);
    expect(way()).toEqual(["Aurora", "Contas a pagar"]);
  });
});

describe("the looks", () => {
  const offered = () => [...container.querySelectorAll("[data-studio-look]")].map((one) => one.textContent);
  it("are four in Advanced and two in Simple", () => {
    show();
    expect(offered()).toEqual(["Structure", "Resources", "Links", "Activity"]);
    setAdvancedMode(false);
    show();
    expect(offered()).toEqual(["Structure", "Activity"]);
    click(button("Activity"));
    expect(button("Activity")!.getAttribute("aria-pressed")).toBe("true");
  });

  it("of activity fades what stands still, and says when all of it does", () => {
    show("activity");
    expect(faded()).toEqual([]);
    expect(container.textContent).toContain("Nothing in progress now");
    bots = new Map([["bot:led", { state: "working" }], ["bot:rev", { state: "ready" }], ["bot:fix", { state: "done" }]]);
    show("activity");
    expect(faded().sort()).toEqual([REV, SEC, `${PAY}/person:rui`, LAB, FIX].sort());
    expect(container.textContent).toContain("1 bot in progress");
    expect(container.textContent).not.toContain("Nothing in progress now");
    show("structure");
    expect(faded()).toEqual([]);
  });
});

describe("the lines", () => {
  it("say which are of the administration, on the note and in the sentence", () => {
    view.links[0]!.administration = true;
    try {
      show("links");
      expect([...container.querySelectorAll("[data-studio-link-note]")].map((note) => note.textContent)).toEqual(["2From the administration"]);
      expect(container.querySelector("[data-studio-links] li")!.textContent).toBe("Conciliador to Amostras: Active. From the administration");
    } finally { delete view.links[0]!.administration; }
  });

  it("are all there in the look of links, each state with a word and a stroke of its own", () => {
    show("links");
    expect(lines()).toEqual(["active", "paused"]);
    const strokes = [...container.querySelectorAll("[data-studio-link]")].map((line) => line.getAttribute("stroke-dasharray"));
    expect(new Set(strokes).size).toBe(2);
    expect([...container.querySelectorAll("[data-studio-link-note]")].map((note) => note.textContent)).toEqual(["2"]);
    expect([...container.querySelectorAll("[data-studio-legend] li")].map((entry) => entry.textContent)).toEqual(["Active", "Paused", "Mixed"]);
    expect([...container.querySelectorAll("[data-studio-links] li")].map((entry) => entry.textContent)).toEqual(["Conciliador to Amostras: Active", "Amostras to Conciliador: Active", "Revisora to Amostras: Paused"]);
  });

  it("show between two nodes at the edge of the map, where the line goes round by the outside", () => {
    const { links } = view;
    view.links = [link("l1", "bot:led", "bot:rev")];
    try { show("links"); expect(lines()).toEqual(["active"]); } finally { view.links = links; }
  });

  it("become one between two closed units", () => {
    show("links", new Map([[PAY, false], [LAB, false]]));
    expect(lines()).toEqual(["mixed"]);
    expect(container.querySelector("[data-studio-link-note]")!.textContent).toBe("3");
    over(PAY);
    expect(container.querySelector("[data-studio-link-note]")!.textContent).toBe("3Mixed");
  });

  it("are only those of the focus elsewhere, and light where they end", () => {
    show("structure", new Map([[LAB, false]]));
    expect(lines()).toEqual([]);
    over(REV);
    expect(lines()).toEqual(["paused"]);
    expect(faded()).not.toContain(LAB);
  });

  it("run while work goes through them, and stand still when motion is reduced", () => {
    work = [{ from: "bot:led", to: "bot:fix" }];
    show();
    expect(lines()).toEqual(["active"]);
    const line = container.querySelector("[data-studio-link]")!;
    expect(line.getAttribute("class")).toContain("animate-link-flow");
    expect(line.getAttribute("class")).toContain("motion-reduce:animate-none");
    expect(container.querySelector("[data-studio-link-note]")!.textContent).toBe("In use");
  });

  it("keep their stroke and their dashes as thick on the screen from afar", () => {
    show("links");
    const drawn = () => { const line = container.querySelector('[data-studio-link="paused"]')!; return [Number(line.getAttribute("stroke-width")), Number(line.getAttribute("stroke-dasharray")!.split(" ")[0])]; };
    const near = drawn();
    flushSync(() => camera.set({ x: 2000, y: 1000, scale: 0.6 }));
    const far = drawn();
    expect(far[0]! * 0.6).toBeGreaterThanOrEqual(near[0]! * 0.9);
    expect(far[1]! / far[0]!).toBeCloseTo(near[1]! / near[0]!);
  });

  it("start where the map does, whatever way the page reads", () => {
    show("links");
    for (const drawing of container.querySelectorAll<SVGElement>("[data-studio-world] > svg")) expect([drawing.style.left, drawing.style.top]).toEqual(["0px", "0px"]);
  });

  it("tells what a bot has while it is the only one selected, so as not to cover the next ones to choose", () => {
    show();
    const space = (key: string) => { flushSync(() => one(key).focus()); flushSync(() => { one(key).dispatchEvent(new KeyboardEvent("keydown", { key: " ", bubbles: true, cancelable: true })); }); };
    const told = () => [...container.querySelectorAll<HTMLElement>("[data-studio-node][aria-describedby]")].map(({ dataset }) => dataset.key);
    space(LED);
    expect(told()).toEqual([LED]);
    space(REV);
    expect(told()).toEqual([]);
    expect(faded()).not.toContain(LED);
    space(REV);
    expect(told()).toEqual([LED]);
  });
});

describe("the work under way", () => {
  const strokes = () => [...container.querySelectorAll<SVGElement>("[data-studio-work]")];
  const notes = () => [...container.querySelectorAll("[data-studio-work-note]")].map((note) => note.textContent);
  const legend = () => [...container.querySelectorAll("[data-studio-legend] li")].map((entry) => entry.textContent);
  beforeEach(() => { work = [{ from: "bot:led", to: "bot:rev" }, { from: "bot:rev", to: "bot:sec", queued: true }]; });

  it("is drawn in the look of activity alone, where a line is only permission elsewhere", () => {
    for (const look of ["structure", "resources", "links"] as const) {
      show(look);
      expect(strokes(), look).toEqual([]);
      expect(legend(), look).not.toContain("Work in progress");
    }
    show("activity");
    expect(strokes().map((line) => line.getAttribute("data-studio-work"))).toEqual(["running", "queued"]);
  });

  it("tells itself from a link, and the waiting from the running, by more than the colour", () => {
    show("activity");
    const [running, queued] = strokes() as [SVGElement, SVGElement];
    for (const line of [running, queued]) expect(line.getAttribute("stroke-linecap"), "beads, where a link has dashes").toBe("round");
    expect(running.getAttribute("stroke-dasharray")).not.toBe(queued.getAttribute("stroke-dasharray"));
    expect(notes()).toEqual(["Waiting in line"]);
    expect(legend()).toEqual(["Work in progress", "Waiting in line"]);
  });

  it("moves only while it runs, and stands still when motion is reduced", () => {
    show("activity");
    const [running, queued] = strokes() as [SVGElement, SVGElement];
    expect(running.getAttribute("class")).toContain("animate-link-flow");
    expect(running.getAttribute("class")).toContain("motion-reduce:animate-none");
    expect(queued.getAttribute("class") ?? "").not.toContain("animate");
  });

  it("keeps lit the bots it joins, and fades what is not of the node in focus", () => {
    show("activity");
    expect(faded()).not.toContain(LED);
    expect(faded()).not.toContain(SEC);
    expect(faded()).toContain(FIX);
    over(LED);
    expect(faded()).not.toContain(REV);
    expect(strokes().map((line) => line.parentElement!.classList.contains("opacity-25"))).toEqual([false, true]);
  });

  it("says its state on the link it runs through, and has a line of its own while it waits", () => {
    const said = () => [...container.querySelectorAll("[data-studio-link-note]")].map((note) => note.textContent);
    work = [{ from: "bot:led", to: "bot:fix" }];
    show("activity");
    expect([lines(), strokes(), said()]).toEqual([["active"], [], ["Work in progress"]]);
    show("structure");
    expect(said(), "out of the activity it is only a permission in use").toEqual(["In use"]);
    work = [...work, { from: "bot:led", to: "bot:fix", queued: true }];
    show("activity");
    expect(said()).toEqual(["Work in progress"]);
    expect(notes()).toEqual(["Waiting in line"]);
  });

  it("explains the link in use beside the work, when both lines show", () => {
    const { links } = view;
    view.links = [link("l9", "unit:pay", "unit:lab")];
    try {
      work = [{ from: "bot:led", to: "bot:fix" }];
      show("activity");
      expect([lines(), strokes().length]).toEqual([["active"], 1]);
      expect(legend()).toEqual(["Work in progress", "Link in use"]);
      expect(container.querySelector("[data-studio-legend] li:last-child path")!.getAttribute("stroke-dasharray"), "the stroke of the map").toBe("12 8");
      expect([...container.querySelectorAll<HTMLElement>("[data-studio-legend] li")].map(({ title }) => title)).toEqual(["Who is working for whom", "Where the work is allowed to go through"]);
      work = [];
      show("activity");
      expect(legend()).toEqual([]);
    } finally { view.links = links; }
  });

  it("has a legend only for what there is", () => {
    work = [];
    show("activity");
    expect(legend()).toEqual([]);
    expect(strokes()).toEqual([]);
  });

  it("reads the same from right to left", () => {
    document.documentElement.dir = "rtl";
    try {
      show("activity");
      expect(strokes()).toHaveLength(2);
      expect(container.querySelector("[data-studio-legend]")!.className).not.toMatch(/\b(?:left|right|ml|mr|pl|pr)-/);
    } finally { document.documentElement.removeAttribute("dir"); }
  });
});
