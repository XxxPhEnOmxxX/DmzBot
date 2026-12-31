// @vitest-environment happy-dom
import { renderMark, renderedSince } from "@/testing/render-counts";
import { createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { flushSync } from "react-dom";
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from "vitest";
import type { StudioItem, StudioNode, StudioView } from "../../../shared/studio";
import { setLocale } from "@/lib/i18n";
import { setAdvancedMode } from "@/lib/interface-mode";
import { createCamera, type Camera } from "@/lib/studio/camera";
import { BASE_TEXT, enlargement, smallestScale, type Detail, type StudioLook } from "@/lib/studio/detail";
import { studioFixture } from "@/lib/studio/fixtures";
import type { Happening } from "@/lib/studio/happenings";
import type { Handed } from "@/lib/studio/lines";
import type { OpenedChoice } from "@/lib/studio/opened";
import type { Bot } from "@/state/store";
import type { TreeNode } from "@/lib/studio/tree";
import { MAX_DRAWN } from "@/lib/studio/visible";
import type { BotShow } from "./BotNode";
import { StudioTreeView } from "./StudioTreeView";

const node = (id: string, name: string, more: Partial<StudioNode> = {}): StudioNode => ({ id, kind: id.split(":")[0]!, name, can: [], ...more });
const item = (holder: string, family: string, name: string, more: Partial<StudioItem> = {}): StudioItem => ({ id: `${holder}/${family}/${name}`, holder, family, name, meaning: "assigned", origin: { kind: "own" }, can: [], ...more });
const LONG = "Conciliação de títulos em aberto com o extrato do banco e o sistema de contas SA";
const base: StudioView = {
  version: "1", root: "company", links: [], unavailable: [],
  nodes: [node("company", "Aurora"), node("unit:pay", "Contas a pagar"), node("unit:eng", "Engenharia", { state: "paused" }), node("bot:led", "Conciliador"), node("bot:rev", "Revisora", { state: "paused" }), node("bot:sec", "Reservado", { items: "withheld" }), node("person:rui", "Rui Teles"), node("robot:arm", "Braço")],
  places: [{ node: "unit:pay", parent: "company" }, { node: "unit:eng", parent: "company" }, { node: "bot:led", parent: "unit:pay" }, { node: "bot:sec", parent: "unit:pay" }, { node: "bot:rev", parent: "unit:eng" }, { node: "person:rui", parent: "unit:pay", role: "responsible" }, { node: "robot:arm", parent: "unit:eng" }],
  items: [
    item("bot:led", "mcp", "Planilha", { origin: { kind: "inherited", from: "unit:pay" }, meaning: "granted" }), item("bot:led", "mcp", "Agenda", { origin: { kind: "blocked" }, meaning: "granted" }),
    item("bot:led", "mcp", "Banco"), item("bot:led", "routine", "Fechamento", { state: "paused" }),
  ],
};
const at: Record<Detail, number> = { 1: 0.4, 2: 0.6, 3: 1, 4: 1.3 };

let container: HTMLDivElement, root: Root, camera: Camera, choice: OpenedChoice, retry: Mock<() => void>, chosen: Mock<(node: TreeNode) => void>;
let happening: readonly Happening[], heard: Set<() => void>;
const happenings = { get: () => happening, subscribe: (listener: () => void) => { heard.add(listener); return () => { heard.delete(listener); }; } };
const happens = (...now: Happening[]) => flushSync(() => { happening = now; for (const listener of heard) listener(); });
let props: { person?: string; work?: readonly Handed[]; view: StudioView; look: StudioLook; bots: ReadonlyMap<string, BotShow> };
const SIZE = { width: 4000, height: 2000 };
const elementRect = HTMLElement.prototype.getBoundingClientRect;

function draw(more: Partial<typeof props> = {}) {
  props = { ...props, ...more };
  flushSync(() => root.render(createElement(StudioTreeView, { ...props, camera, happenings, choice, onChoice: (next) => { choice = next; draw(); }, onChoose: chosen, onOpen: () => {}, onRetry: retry })));
}
const zoom = (scale: number) => flushSync(() => camera.set({ x: SIZE.width / 2, y: SIZE.height / 2, scale }));
const all = () => [...container.querySelectorAll<HTMLElement>("[data-studio-node]")];
const one = (key: string) => container.querySelector<HTMLElement>(`[data-key="${key}"]`);
const text = (key: string) => one(key)?.textContent ?? null;
const button = (name: string) => [...container.querySelectorAll<HTMLButtonElement>("button")].find((found) => (found.getAttribute("aria-label") ?? found.textContent) === name);
const press = (name: string) => flushSync(() => button(name)!.click());
const LED = "company/unit:pay/bot:led";

beforeEach(() => {
  setLocale("en");
  setAdvancedMode(true);
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement) { return this.matches("[data-studio-canvas]") ? new DOMRect(0, 0, SIZE.width, SIZE.height) : elementRect.call(this); };
  camera = createCamera({ x: SIZE.width / 2, y: SIZE.height / 2, scale: 1 });
  choice = new Map();
  happening = [];
  heard = new Set();
  retry = vi.fn();
  chosen = vi.fn();
  props = { view: base, look: "structure", bots: new Map() };
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  draw();
});
afterEach(() => {
  flushSync(() => root.unmount());
  container.remove();
  HTMLElement.prototype.getBoundingClientRect = elementRect;
  vi.unstubAllGlobals();
});

describe("each level", () => {
  it("writes nothing under 12 px on the screen", () => {
    draw({ view: { ...base, unavailable: ["skill"] }, bots: new Map([["bot:led", { state: "working", line: "Checking the statement" }]]) });
    for (const detail of [1, 2, 3, 4] as const) {
      zoom(at[detail]);
      if (detail === 4) for (const family of ["Tools", "Routines"]) press(`Open ${family}, ${family === "Tools" ? 3 : 1} inside`);
      const written = all().flatMap((found) => [...found.querySelectorAll("*")]).flatMap((found) => /(?:^|\s)text-\[([\d.]+)px\]/.exec(found.getAttribute("class") ?? "")?.[1] ?? []).map(Number);
      expect(written.length).toBeGreaterThan(3);
      expect(Math.min(...written)).toBeGreaterThanOrEqual(BASE_TEXT);
      for (const found of all()) {
        const texts = [...found.querySelectorAll("*")].filter((inner) => [...inner.childNodes].some((child) => child.nodeType === 3 && child.textContent!.trim()));
        for (const inner of texts) expect(inner.closest("[class*='text-[']"), inner.outerHTML).not.toBeNull();
        const larger = Number(/scale\(([\d.]+)\)/.exec(found.innerHTML)![1]);
        expect(larger).toBeCloseTo(enlargement(detail), 3);
        expect(BASE_TEXT * larger * smallestScale(detail)).toBeGreaterThan(11.99);
      }
    }
  });

  it("goes from the units to what each bot has", () => {
    zoom(at[1]);
    expect(all().map((found) => found.dataset.key)).toEqual(["company", "company/unit:pay", "company/unit:eng"]);
    zoom(at[2]);
    expect(one(LED)!.querySelector("button")!.textContent).toBe("Conciliador");
    zoom(at[3]);
    expect(text(LED)).toContain("Ready");
    expect(one(`${LED}/family:bot:led:mcp`)).toBeNull();
    zoom(at[4]);
    expect(text(`${LED}/family:bot:led:mcp`)).toContain("Tools");
  });

  it("counts bots, and those waiting for the person, once each", () => {
    const twice: StudioView = { ...base, places: [...base.places, { node: "bot:led", parent: "unit:eng" }] };
    draw({ view: twice, bots: new Map([["bot:led", { state: "needs-you" }]]) });
    zoom(at[1]);
    expect(text("company")).toBe("Aurora3 bots1 needs you");
    expect(text("company/unit:pay")).toContain("2 bots");
    expect(text("company/unit:eng")).toContain("Paused");
  });

  it("keeps what is under the cursor when the level changes", () => {
    zoom(0.7);
    const spot = () => {
      const { x, y, scale } = camera.get(), { style } = one("company/unit:pay")!;
      return { x: (cursor.x - x - parseFloat(style.left) * scale) / (parseFloat(style.width) * scale), y: (cursor.y - y - parseFloat(style.top) * scale) / (parseFloat(style.height) * scale) };
    };
    const { x, y, scale } = camera.get(), { style } = one("company/unit:pay")!;
    const cursor = { x: x + (parseFloat(style.left) + parseFloat(style.width) * 0.25) * scale, y: y + (parseFloat(style.top) + parseFloat(style.height) * 0.75) * scale };
    for (const factor of [1.3, 1.5, 0.6, 0.6, 0.6]) {
      flushSync(() => camera.zoomAt(cursor, factor));
      expect(spot().x).toBeCloseTo(0.25, 2);
      expect(spot().y).toBeCloseTo(0.75, 2);
    }
  });

  it("draws no component while the map only moves", () => {
    const mark = renderMark();
    flushSync(() => camera.set({ x: SIZE.width / 2 + 20, y: SIZE.height / 2 - 10, scale: 1.02 }));
    expect(renderedSince(mark)).toEqual([]);
  });

  describe("the lines, on a large map with everything open", () => {
    const strokes = () => [...container.querySelectorAll("[data-studio-world] > svg > path")].map((path) => path.getAttribute("d")!);
    const numbers = () => strokes().flatMap((d) => d.match(/-?[\d.]+(?:e-?\d+)?/g) ?? []).map(Number);
    beforeEach(() => {
      const big = studioFixture(1200);
      choice = new Map(big.nodes.flatMap(({ id, kind }) => (kind === "unit" ? [[`company/${id}`, true] as const] : [])));
      SIZE.width = 1440;
      SIZE.height = 900;
      flushSync(() => root.unmount());
      root = createRoot(container);
      camera = createCamera({ x: 700, y: 450, scale: 1 });
      draw({ view: big });
    });
    afterEach(() => { SIZE.width = 4000; SIZE.height = 2000; });

    it("are only as long as what is near the screen, though the node of the Tab key is far from it", () => {
      flushSync(() => camera.set({ x: 700, y: -3000, scale: 1 }));
      expect(one("company")).not.toBeNull();
      const heights = numbers().filter((_, at) => at % 2 === 1);
      expect(heights.length).toBeGreaterThan(0);
      expect(Math.min(...heights)).toBeGreaterThanOrEqual(3000 - 4 * 390);
      expect(Math.max(...heights)).toBeLessThanOrEqual(3000 + 900 + 4 * 390);
    });

    /** Where each stroke that starts and ends past the margin is at the middle of the screen's height, on the screen. */
    const crossing = (selector: string) => {
      const { x, y, scale } = camera.get(), found: number[] = [];
      for (const path of container.querySelectorAll(selector)) for (const piece of path.getAttribute("d")!.split("M").slice(1)) {
        const [x1, y1, c1, d1, c2, d2, x2, y2] = piece.match(/-?[\d.]+(?:e-?\d+)?/g)!.map(Number) as [number, number, number, number, number, number, number, number];
        const tops = [y1 * scale + y, y2 * scale + y].sort((a, b) => a - b) as [number, number];
        if (tops[0] > -390 || tops[1] < SIZE.height + 390) continue;
        for (let t = 0; t <= 1; t += 0.001) {
          const u = 1 - t, mix = (a: number, b: number, c: number, e: number) => a * u ** 3 + 3 * b * t * u ** 2 + 3 * c * t ** 2 * u + e * t ** 3;
          if (mix(y1, d1, d2, y2) * scale + y >= SIZE.height / 2 === y2 > y1) { found.push(mix(x1, c1, c2, x2) * scale + x); break; }
        }
      }
      return found.filter((at) => at >= 0 && at <= SIZE.width);
    };

    it("go across the screen between two nodes that are both far from it", () => {
      const right = parseFloat(one("company")!.style.left) + parseFloat(one("company")!.style.width);
      flushSync(() => camera.set({ x: SIZE.width / 2 - right - 40, y: -2500, scale: 1 }));
      expect(crossing("[data-studio-world] > svg > path").length).toBeGreaterThan(0);
    });

    it("are over the area of every unit that is on the screen, also where none of its nodes is near", () => {
      choice = new Map(props.view.nodes.map(({ id }) => [`company/${id}`, true] as const));
      draw();
      const known = new Map<string, DOMRect>(), drawn = () => new Set([...container.querySelectorAll<HTMLElement>("[data-studio-area]")].map(({ dataset, style }) => {
        known.set(dataset.studioArea!, new DOMRect(parseFloat(style.left), parseFloat(style.top), parseFloat(style.width), parseFloat(style.height)));
        return dataset.studioArea!;
      }));
      const views = [-2600, -1900, -1200, -500, 200, 900, 1600].flatMap((left) => Array.from({ length: 24 }, (_, at) => ({ x: -left, y: 6000 - at * 500, scale: 1 })));
      const seen = views.map((view) => { flushSync(() => camera.set(view)); return drawn(); });
      views.forEach(({ x, y }, at) => {
        const missing = [...known].filter(([key, box]) => box.left + x < SIZE.width && box.right + x > 0 && box.top + y < SIZE.height && box.bottom + y > 0 && !seen[at]!.has(key));
        expect(missing.map(([key]) => key), `at ${x}, ${y}`).toEqual([]);
      });
      expect(known.size).toBeGreaterThan(8);
    });

    it("of a permission, or of the work, go across it too, whole and with their curve", () => {
      for (const look of ["links", "activity"] as const) {
        draw({ look, work: props.view.links.map(({ from, to }) => ({ from, to })) });
        const selector = look === "links" ? "[data-studio-link]" : "[data-studio-work]";
        let seen = 0;
        for (let y = 4000; y > -9000 && !seen; y -= 450) {
          for (const x of [1600, 700, -300]) { flushSync(() => camera.set({ x, y, scale: 1 })); seen += crossing(selector).length; }
        }
        expect(seen, look).toBeGreaterThan(0);
      }
    });

    it("of a permission or of the work are only as long as what is near, and their dashes stay where they were", () => {
      draw({ look: "activity", work: props.view.links.map(({ from, to }) => ({ from, to })) });
      const drawn = () => [...container.querySelectorAll<SVGElement>("[data-studio-work], [data-studio-link]")];
      const long = new Set<string>();
      for (let y = 1000; y > -9000; y -= 450) {
        flushSync(() => camera.set({ x: 700, y, scale: 1 }));
        for (const path of drawn()) {
          const heights = path.getAttribute("d")!.match(/-?[\d.]+(?:e-?\d+)?/g)!.map(Number).filter((_, at) => at % 2 === 1);
          expect(Math.max(...heights) - Math.min(...heights)).toBeLessThanOrEqual(900 + 8 * 390);
          const offset = path.getAttribute("stroke-dashoffset"), from = path.style.getPropertyValue("--link-flow-from");
          // What runs starts from there as well.
          expect(from).toBe((path.getAttribute("class") ?? "").includes("animate-link-flow") ? `${offset}px` : "");
          if (Number(offset)) long.add(offset!);
        }
      }
      expect(long.size).toBeGreaterThan(1);
    });

    it("are not drawn again while the map moves inside what is near", () => {
      flushSync(() => camera.set({ x: 690, y: 440, scale: 1 }));
      const before = [...container.querySelectorAll("[data-studio-world] > svg > path")].map((path) => path.getAttribute("d"));
      const mark = renderMark();
      flushSync(() => camera.set({ x: 670, y: 420, scale: 1.02 }));
      expect(renderedSince(mark).filter(({ component }) => component === "StudioLines")).toEqual([]);
      expect(strokes()).toEqual(before);
    });
  });

  it("never draws more than the ceiling, and shows less of each instead", () => {
    SIZE.width = 6000;
    SIZE.height = 4000;
    try {
      flushSync(() => root.unmount());
      root = createRoot(container);
      camera = createCamera({ x: 3000, y: 2000, scale: 0.9 });
      const big = studioFixture(1200);
      choice = new Map(big.nodes.flatMap(({ id, kind }) => (kind === "unit" ? [[`company/${id}`, true] as const] : [])));
      draw({ view: big, look: "resources" });
      expect(all().length).toBeLessThan(MAX_DRAWN);
      expect(all().length).toBeGreaterThan(0);
      expect(one("company")!.dataset.detail).not.toBe("3");
    } finally {
      SIZE.width = 4000;
      SIZE.height = 2000;
    }
  });
});

describe("opening and closing", () => {
  it("keeps closed what was closed by hand, until the zoom is followed again", () => {
    zoom(at[4]);
    press("Close Conciliador");
    zoom(at[3]);
    zoom(at[4]);
    expect(one(`${LED}/family:bot:led:mcp`)).toBeNull();
    choice = new Map();
    draw();
    expect(one(`${LED}/family:bot:led:mcp`)).not.toBeNull();
  });

  it("holds the node still on the screen", () => {
    // Beside another unit, so that its own place in the layout changes with its branch.
    draw({ view: { ...base, places: base.places.map((place) => (place.parent === "company" ? { ...place, side: "right" as const } : place)) } });
    zoom(at[4]);
    const top = () => camera.get().y + parseFloat(one("company/unit:pay")!.style.top) * camera.get().scale;
    const before = top();
    press("Close Contas a pagar");
    expect(one(LED)).toBeNull();
    expect(top()).toBeCloseTo(before, 6);
    expect(button("Open Contas a pagar, 3 inside")!.getAttribute("aria-expanded")).toBe("false");
    press("Open Contas a pagar, 3 inside");
    expect(one(LED)).not.toBeNull();
  });

  it("says which node was chosen, and a click on a family opens it", () => {
    zoom(at[4]);
    flushSync(() => one(LED)!.querySelector("button")!.click());
    expect(chosen.mock.lastCall![0]).toMatchObject({ key: LED, id: "bot:led" });
    press("Open Tools, 3 inside");
    expect(text(`${LED}/family:bot:led:mcp/bot:led%2Fmcp%2FBanco`)).toContain("Banco");
    expect(chosen).toHaveBeenCalledTimes(1);
  });
});

it("shows a person their own bot from the start, and closes it when they do", () => {
  const view: StudioView = { ...base, nodes: [...base.nodes, node("bot:own", "Assistente do Rui")], places: [...base.places, { node: "bot:own", parent: "person:rui" }] };
  const own = "company/unit:pay/person:rui/bot:own";
  draw({ view });
  expect(one(own)).toBeNull();
  draw({ person: "person:rui" });
  expect(one(own)).not.toBeNull();
  press("Close Rui Teles");
  expect(one(own)).toBeNull();
});

describe("what a bot is doing", () => {
  const known = (id: string, name: string): Bot => ({ id, name, threadId: `t-${id}`, messages: [], unread: false } as unknown as Bot);
  const say = (botId: string, kind: Happening["kind"], at = 0): Happening => ({ botId, kind, at, until: null });
  const balloons = () => [...container.querySelectorAll<HTMLElement>("[data-balloon]")].map((found) => [found.closest<HTMLElement>("[data-key]")!.dataset.key, found.dataset.balloon]);
  const REV = "company/unit:eng/bot:rev";
  beforeEach(() => draw({ bots: new Map([["bot:led", { bot: known("led", "Conciliador"), state: "needs-you" }], ["bot:rev", { bot: known("rev", "Revisora"), state: "paused" }]]) }));

  it("has a mark of its own at every level, in words from level 3", () => {
    zoom(at[2]);
    expect(one(LED)!.querySelector("[data-bot-state-mark=needs-you]")!.textContent).toBe("");
    expect(one(LED)!.querySelector("button")!.getAttribute("aria-label")).toBe("Conciliador, Needs you");
    zoom(at[3]);
    expect(one(LED)!.querySelector("[data-bot-state-mark=needs-you]")!.textContent).toBe("Needs you");
    expect(one("company/unit:pay/bot:sec")!.querySelector("[data-bot-state-mark=ready]")).not.toBeNull();
  });

  it("agrees with the mascot", () => {
    expect(one(REV)!.querySelector("[data-bot-state]")!.getAttribute("data-bot-state")).toBe("sleeping");
    expect(container.querySelectorAll("[data-ipe-avatar]").length).toBeGreaterThan(2);
  });

  it("shows a balloon over its own bot, above the nodes around it, and from level 3 on", () => {
    happens(say("led", "needs-you"));
    expect(balloons()).toEqual([[LED, "needs-you"]]);
    expect(one(LED)!.classList.contains("z-10")).toBe(true);
    expect(one(REV)!.classList.contains("z-10")).toBe(false);
    zoom(at[2]);
    expect(balloons()).toEqual([]);
    zoom(at[3]);
    happens();
    expect(balloons()).toEqual([]);
  });

  it("gives the three balloons to bots on the screen, not to those drawn past its edge", () => {
    const places = Array.from({ length: 5 }, (_, index) => index), ids = places.map((index) => `b${index}`);
    draw({
      view: { ...base, nodes: [node("company", "Aurora"), ...ids.map((id) => node(`bot:${id}`, id))], places: ids.map((id) => ({ node: `bot:${id}`, parent: "company", side: "right" as const })), items: [] },
      bots: new Map(ids.map((id) => [`bot:${id}`, { bot: known(id, id), state: "ready" as const }])),
    });
    happens(...ids.map((id, index) => say(id, index < 1 ? "failed" : "done", index)));
    expect(balloons()).toHaveLength(3);
    // The first bot, the most pressing, goes just past the top edge: still drawn, no longer seen.
    const top = parseFloat(one("company/bot:b0")!.style.top), height = parseFloat(one("company/bot:b0")!.style.height);
    flushSync(() => camera.set({ ...camera.get(), y: -(top + height + 1) }));
    expect(one("company/bot:b0")).not.toBeNull();
    expect(balloons().map(([key]) => key)).toEqual(["company/bot:b2", "company/bot:b3", "company/bot:b4"]);
  });

  it("draws one bot again for its balloon, not the whole tree", () => {
    const mark = renderMark();
    happens(say("led", "done"));
    expect(renderedSince(mark).filter(({ component }) => component === "BotNode")).toHaveLength(1);
  });
});

describe("what a bot has", () => {
  const items = () => { zoom(at[4]); press("Open Tools, 3 inside"); press("Open Routines, 1 inside"); };
  const said = (name: string) => all().find((found) => found.dataset.kind === "item" && found.textContent!.includes(name))!;

  it("says where each item came from in words, and has no switch", () => {
    items();
    expect(said("Planilha").textContent).toContain("Inherited from Contas a pagar");
    expect(said("Agenda").textContent).toContain("Blocked here");
    expect(said("Banco").textContent).toContain("Own");
    expect(said("Fechamento").textContent).toContain("Paused");
    for (const name of ["Planilha", "Agenda", "Banco", "Fechamento"]) expect(said(name).querySelector("button, [role=switch], input")).toBeNull();
  });

  it("says that the resources are not for this person to see, and counts nothing", () => {
    zoom(at[4]);
    const secret = one("company/unit:pay/bot:sec/withheld:bot:sec")!;
    expect(secret.textContent).toBe("You can't see this bot's resources");
    expect(one("company/unit:pay/bot:sec")!.textContent).not.toMatch(/\d/);
  });

  it("says that a family did not load, and offers to try again", () => {
    draw({ view: { ...base, unavailable: ["skill"] } });
    zoom(at[4]);
    const family = one(`${LED}/family:bot:led:skill`)!;
    expect(family.textContent).toContain("Skills");
    expect(family.textContent).toContain("Didn't load");
    flushSync(() => family.querySelector("button")!.click());
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it("draws the name of what a bot has before its items come, and the rest once they do", () => {
    const led = (id: string) => id === "bot:led", mine = base.items.filter(({ holder }) => led(holder)), has: Record<string, string[]> = {};
    for (const { family, name } of mine) (has[family] ??= []).push(name);
    const banco = `${LED}/family:bot:led:mcp/bot:led%2Fmcp%2FBanco`;
    draw({ view: { ...base, nodes: base.nodes.map((one) => (led(one.id) ? { ...one, has } : one)), items: base.items.filter(({ holder }) => !led(holder)) } });
    zoom(at[4]);
    press("Open Tools, 3 inside");
    expect(text(banco)).toBe("Banco");
    draw({ view: base });
    expect(text(banco)).toContain("Banco");
    expect(text(banco)).not.toBe("Banco");
  });

  it("stays out of Simple", () => {
    setAdvancedMode(false);
    draw();
    zoom(at[4]);
    expect(new Set(all().map((found) => found.dataset.kind))).toEqual(new Set(["company", "unit", "bot", "person"]));
    expect(button("Close Conciliador")).toBeUndefined();
  });
});

describe("a node", () => {
  it("of a kind it doesn't know shows its name", () => {
    expect(text("company/unit:eng/robot:arm")).toBe("Braço");
  });

  it("keeps an 80 letter name on one line, whole in its title", () => {
    expect(LONG).toHaveLength(80);
    draw({ view: { ...base, nodes: base.nodes.map((found) => ({ ...found, name: LONG })), items: base.items.map((found) => ({ ...found, name: LONG })) } });
    for (const detail of [1, 2, 3, 4] as const) {
      zoom(at[detail]);
      const names = all().flatMap((found) => [...found.querySelectorAll<HTMLElement>("*")]).filter((found) => found.childElementCount === 0 && found.textContent === LONG);
      expect(names.length).toBeGreaterThan(0);
      for (const found of names) {
        expect(found.closest(".truncate")).not.toBeNull();
        expect(found.closest("[title]")!.getAttribute("title")).toBe(LONG);
      }
    }
  });

  describe("of people", () => {
    const lia = "person:lia", others = "company/people:others", channels = `${others}/${lia}/family:${lia}:person-channel`;
    const states = ["active", "linked", "asked", "waiting", "again", "open", "brand-new"];
    const people: StudioView = { ...base, unavailable: [],
      nodes: [...base.nodes, node("people:others", "Other people"), node(lia, "Lia Moura"), node("person:new", "new@acme.test", { state: "invited" }), node("person:off", "Caio", { state: "inactive" })],
      places: [...base.places, { node: "people:others", parent: "company" }, ...[lia, "person:new", "person:off"].map((one) => ({ node: one, parent: "people:others" })), { node: "person:rui", parent: "bot:led", role: "resource" }],
      items: [...base.items, ...states.map((state) => item(lia, "person-channel", state, { state }))],
    };
    const named = (key: string) => document.getElementById(one(key)!.getAttribute("aria-labelledby")!)!.textContent;

    it("keeps the others closed, and says how many they are", () => {
      draw({ view: people });
      expect(text(others)).toContain("3 people");
      expect(one(`${others}/${lia}`)).toBeNull();
      setAdvancedMode(false);
      draw();
      expect(text(others)).toContain("Other people");
      press("Open Other people, 3 inside");
      expect(one(`${others}/${lia}`)).not.toBeNull();
    });

    it("says how an account is, and what a bot turns to someone for, in the node's name", () => {
      choice = new Map([[others, true], [LED, true]]);
      draw({ view: people });
      expect(named(`${others}/person:new`)).toContain("Invited");
      expect(named(`${others}/person:off`)).toContain("Turned off");
      expect(named(`${LED}/person:rui`)).toContain("Gets what the bot can't resolve");
    });

    it("says how each channel is by a word, and nothing of where it came from", () => {
      choice = new Map([[others, true], [`${others}/${lia}`, true], [channels, true]]);
      draw({ view: people });
      zoom(at[4]);
      expect(text(channels)).toContain("Channels");
      const said = Object.fromEntries(states.map((state) => [state, text(`${channels}/${lia}%2Fperson-channel%2F${state}`)]));
      expect(said).toEqual({ active: "activeActive", linked: "linkedLinked", asked: "askedAsked for, not linked yet", waiting: "waitingWaiting for a yes on the web", again: "againTo be confirmed again", open: "openNot linked", "brand-new": "brand-new" });
    });
  });

  it("tells a person's part and a bot's state by words", () => {
    expect(text("company/unit:pay/person:rui")).toContain("Responsible");
    expect(text("company/unit:eng/bot:rev")).toContain("Paused");
    zoom(at[2]);
    expect(one("company/unit:eng/bot:rev")!.querySelector("button")!.getAttribute("aria-label")).toBe("Revisora, Paused");
  });
});

it("makes room inside a group for the word of a mark, what changed or what a bot asks alike", () => {
  const roomy = () => all().filter((found) => found.querySelector("[data-studio-room]")).map((found) => found.dataset.key);
  const view = (more: object) => flushSync(() => root.render(createElement(StudioTreeView, { ...props, camera, happenings, choice, onChoice: () => {}, onChoose: chosen, onOpen: () => {}, onRetry: retry, ...more })));
  zoom(at[2]);
  expect(roomy()).toEqual([]);
  view({ marked: new Set(["unit:pay"]) });
  expect(roomy()).toEqual(["company/unit:pay"]);
  view({ botAsked: { nodes: new Set(["unit:eng"]), waiting: true } });
  expect(roomy()).toEqual(["company/unit:eng"]);
});

it("leaves to a request the place where it is drawn: no outline and no word of the change there until it is answered", () => {
  const view = (more: object) => flushSync(() => root.render(createElement(StudioTreeView, { ...props, camera, happenings, choice, onChoice: () => {}, onChoose: chosen, onOpen: () => {}, onRetry: retry, ...more })));
  const drawn = () => [...container.querySelectorAll<HTMLElement>("[data-studio-changed], [data-studio-asked]")].map((mark) => mark.textContent);
  zoom(at[1]);
  // A bot not drawn at this zoom is told on its group: by the place it is the same as a request on the group itself.
  expect(one(LED)).toBeNull();
  view({ marked: new Set(["bot:led"]), botAsked: { nodes: new Set(["unit:pay"]), waiting: false } });
  expect(drawn()).toEqual(["Preview"]);
  view({ marked: new Set(["bot:led", "unit:eng"]), botAsked: { nodes: new Set(["unit:pay"]), waiting: false } });
  expect(drawn()).toEqual(["Changed now", "Preview"]);
  view({ marked: new Set(["bot:led"]) });
  expect(drawn()).toEqual(["Changed now, inside"]);
});

it("makes the same room on a bot, whose face is inside its own box", () => {
  const view = (more: object) => flushSync(() => root.render(createElement(StudioTreeView, { ...props, camera, happenings, choice, onChoice: () => {}, onChoose: chosen, onOpen: () => {}, onRetry: retry, ...more })));
  zoom(at[2]);
  view({ marked: new Set(["bot:led"]) });
  const room = one(LED)!.querySelector("[data-studio-room]")!, face = room.querySelector("div > button")!;
  expect(face.parentElement!.parentElement).toBe(room);
  // What the class asks of the browser is checked on the running map: here, that it reaches a face one box down.
  expect(room.className).toContain("[&>div>button]:pb-3.5");
});
