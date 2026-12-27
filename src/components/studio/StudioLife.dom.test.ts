// @vitest-environment happy-dom
import { createElement } from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { afterEach, expect, it, vi } from "vitest";
import type { StudioView } from "../../../shared/studio";
import type { Gesture } from "@/lib/ipe-motion/types";
import { createCamera } from "@/lib/studio/camera";
import type { BotState } from "@/lib/studio/bot-state";
import type { Bot } from "@/state/store";
import { StudioTreeView } from "./StudioTreeView";

const asked = vi.hoisted(() => ({ latest: new Map<string, { rest?: boolean; gesture?: Gesture }>() }));
vi.mock("@/components/IpeAvatar", () => ({ IpeAvatar: ({ seed, rest, gesture }: { seed: number; rest?: boolean; gesture?: Gesture }) => { asked.latest.set(String(seed), { rest, gesture }); return null; } }));

const elementRect = HTMLElement.prototype.getBoundingClientRect;
afterEach(() => { HTMLElement.prototype.getBoundingClientRect = elementRect; vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it("keeps every mascot at rest, and gives a gesture to one bot at a time, among those on the screen with nothing to do", () => {
  vi.useFakeTimers();
  // Always the last of those it may choose.
  vi.spyOn(Math, "random").mockReturnValue(0.999);
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement) { return this.matches("[data-studio-canvas]") ? new DOMRect(0, 0, 2000, 400) : elementRect.call(this); };
  const states: BotState[] = ["ready", "ready", "ready", "ready", "ready", "ready", "working", "ready"];
  const nodes = states.map((_, at) => ({ id: `bot:b${at}`, kind: "bot", name: `Bot ${at}`, can: [] }));
  const view: StudioView = { version: "1", root: "company", links: [], items: [], unavailable: [], nodes: [{ id: "company", kind: "company", name: "Aurora", can: [] }, ...nodes], places: nodes.map(({ id }) => ({ node: id, parent: "company", side: "right" })) };
  const bots = new Map(states.map((state, at) => [`bot:b${at}`, { state, bot: { id: `b${at}`, name: `Bot ${at}`, threadId: `t${at}`, messages: [], unread: false } as unknown as Bot }]));
  const container = document.createElement("div"), root = createRoot(container);
  document.body.append(container);
  const camera = createCamera({ x: 200, y: 20, scale: 1 }), happenings = { get: () => none, subscribe: () => () => {} }, none: never[] = [];
  flushSync(() => root.render(createElement(StudioTreeView, { view, camera, look: "structure", bots, happenings, choice: new Map(), onChoice() {}, onChoose() {}, onOpen() {}, onRetry() {} })));

  // Bots 4 to 6 are on the screen, and 6 is at work. 7 is drawn past the edge.
  const drawn = [...container.querySelectorAll<HTMLElement>("[data-kind=bot]")].map(({ dataset }) => dataset.key!.split(":")[1]);
  expect(drawn).toContain("b7");
  expect(asked.latest.size).toBe(drawn.length);
  const moving = () => [...asked.latest.values()].filter(({ gesture }) => gesture).length;
  expect([...asked.latest.values()].every(({ rest }) => rest)).toBe(true);
  expect(moving()).toBe(0);

  flushSync(() => vi.advanceTimersByTime(40_000));
  const chosen = () => [...asked.latest].filter(([, { gesture }]) => gesture).map(([seed]) => drawn[[...asked.latest.keys()].indexOf(seed)]);
  expect(chosen()).toEqual(["b5"]);
  flushSync(() => root.unmount());
  container.remove();
});
