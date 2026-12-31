// @vitest-environment happy-dom
import { createElement as h, useEffect, useState } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi, type Mock } from "vitest";
import { setLocale } from "@/lib/i18n";

const map = vi.hoisted(() => ({ broken: false, mounts: 0, seen: [] as { shown: boolean; chatOpen: boolean }[] }));
vi.mock("../lazy-screens", () => ({ StudioPage: (props: { shown: boolean; chatOpen: boolean }) => {
  if (map.broken) throw new Error("no map");
  useEffect(() => { map.mounts++; }, []);
  map.seen.push(props);
  return h("div", { id: "map" });
} }));
const { StudioShell } = await import("./StudioShell");
const { ChatPaneButtons, useChatBesideMap } = await import("./chat-pane");

let container: HTMLDivElement, root: Root, width: number, measure: () => void, close: Mock<() => void>, chatMounts: number;
function Chat() {
  const [files, setFiles] = useState(0), beside = useChatBesideMap();
  useEffect(() => { chatMounts++; }, []);
  return h("main", { "data-beside": beside }, h("textarea"), h("button", { id: "attach", onClick: () => setFiles(files + 1) }, `${files} files`), h(ChatPaneButtons));
}
let props: { chat: boolean; sidePanel: boolean; mapOver: boolean }, back: Mock<() => void>;
const draw = (more: Partial<typeof props> = {}) => {
  props = { ...props, ...more };
  flushSync(() => root.render(h(StudioShell, { chat: props.chat ? h(Chat) : null, sidePanel: props.sidePanel, onCloseChat: close, mapOver: props.mapOver, onBackToChat: back })));
};
const resize = (next: number) => { width = next; flushSync(() => measure()); };
const $ = <T extends HTMLElement>(selector: string) => container.querySelector<T>(selector);
const mapShown = () => { const place = $("[data-studio-map]"); return place !== null && !place.hidden; };
const chatPlace = () => $("[data-studio-chat]")?.dataset.studioChat ?? null;
const press = (selector: string) => flushSync(() => $(selector)!.click());

beforeEach(() => {
  setLocale("en");
  localStorage.clear();
  Object.assign(map, { broken: false, mounts: 0, seen: [] });
  width = 1100; chatMounts = 0; close = vi.fn(); back = vi.fn(); props = { chat: false, sidePanel: false, mapOver: false };
  vi.stubGlobal("ResizeObserver", class { constructor(run: () => void) { measure = run; } observe() {} disconnect() {} });
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(() => new DOMRect(0, 0, width, 800));
  container = document.body.appendChild(document.createElement("div"));
  root = createRoot(container);
});
afterEach(() => { root.unmount(); container.remove(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

it("shows the map alone, then a conversation at 440 beside it", () => {
  draw();
  expect([mapShown(), chatPlace()]).toEqual([true, null]);
  draw({ chat: true });
  expect([mapShown(), chatPlace(), $("[data-studio-chat]")!.style.width, $("main")!.dataset.beside]).toEqual([true, "beside", "440px", "true"]);
  expect(map.seen.at(-1)).toMatchObject({ shown: true, chatOpen: true });
});

it("gives the map's place to an expanded conversation and back, and remembers it", () => {
  draw({ chat: true });
  press("[aria-label='Expand the chat']");
  expect([mapShown(), chatPlace(), $("main")!.dataset.beside]).toEqual([false, "full", "false"]);
  expect(map.seen.at(-1)!.shown).toBe(false);
  flushSync(() => root.unmount());
  root = createRoot(container);
  draw();
  expect(chatPlace()).toBe("full");
  press("[aria-label='Show the map beside the chat']");
  expect([mapShown(), chatPlace()]).toEqual([true, "beside"]);
});

it("gives the map's place to a panel of the conversation and to a narrow window, without offering to expand", () => {
  draw({ chat: true });
  draw({ sidePanel: true });
  expect([mapShown(), $("[data-chat-pane-resize]")]).toEqual([false, null]);
  draw({ sidePanel: false });
  expect(mapShown()).toBe(true);
  resize(688);
  expect([mapShown(), chatPlace(), $("[data-chat-pane-resize]")]).toEqual([false, "full", null]);
  resize(1100);
  expect(mapShown()).toBe(true);
});

it("keeps the draft, the files and the map while one takes the other's place", () => {
  draw({ chat: true });
  const field = $<HTMLTextAreaElement>("textarea")!, drawnMap = $("#map");
  field.value = "Can you send the payment order?";
  press("#attach");
  press("[data-chat-pane-resize]");
  press("[data-chat-pane-resize]");
  draw({ sidePanel: true });
  draw({ sidePanel: false });
  resize(500);
  resize(1100);
  expect($("textarea")).toBe(field);
  expect([field.value, $("#attach")!.textContent, chatMounts]).toEqual(["Can you send the payment order?", "1 files", 1]);
  expect([$("#map"), map.mounts]).toEqual([drawnMap, 1]);
});

it("does not read or draw the map until there is a place for it", () => {
  width = 390;
  draw({ chat: true });
  expect([map.mounts, $("[data-studio-map]")]).toEqual([0, null]);
  draw({ chat: false });
  expect([map.mounts, mapShown()]).toEqual([1, true]);
});

it("closes from the conversation's header", () => {
  draw({ chat: true });
  press("[aria-label='Close the chat']");
  expect(close).toHaveBeenCalledOnce();
});

it("leaves the conversation working when the map breaks, and tries the map again", () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  map.broken = true;
  draw({ chat: true });
  expect([chatPlace(), chatMounts]).toEqual(["beside", 1]);
  expect($("[role=alert]")!.textContent).toContain("Your conversations still work");
  map.broken = false;
  press("[role=alert] button");
  expect($("#map")).not.toBeNull();
});

it("puts the map over a conversation that has its place, as it was, and offers the way back", () => {
  width = 700;
  draw({ chat: true });
  press("#attach");
  const text = $<HTMLTextAreaElement>("textarea")!;
  text.value = "half a message";
  draw({ mapOver: true });
  expect([mapShown(), map.seen.at(-1)]).toMatchObject([true, { shown: true, chatOpen: true }]);
  const chat = $("[data-studio-chat]")!;
  expect(chat.inert).toBe(true);
  // Hidden, it would lose where it was scrolled to.
  expect(chat.className).toMatch(/\binvisible\b/);
  expect(chat.className).not.toMatch(/\bhidden\b/);
  press("[data-studio-back-to-chat]");
  expect(back).toHaveBeenCalledOnce();
  draw({ mapOver: false });
  expect([mapShown(), chatPlace(), chat.inert, $("#attach")!.textContent, text.value, chatMounts]).toEqual([false, "full", false, "1 files", "half a message", 1]);
});

it("needs no way back where both fit, or with no conversation", () => {
  draw({ chat: true, mapOver: true });
  expect([chatPlace(), $("[data-studio-chat]")!.inert, $("[data-studio-back-to-chat]")]).toEqual(["beside", false, null]);
  width = 700;
  resize(700);
  expect($("[data-studio-back-to-chat]")).not.toBeNull();
  draw({ chat: false });
  expect($("[data-studio-back-to-chat]")).toBeNull();
});

it("gives the room back to a conversation the person goes on using beside the map", () => {
  draw({ chat: true, mapOver: true });
  const text = $<HTMLTextAreaElement>("textarea")!;
  // Focus alone may be a window giving it back.
  flushSync(() => text.focus());
  expect(back).not.toHaveBeenCalled();
  flushSync(() => text.dispatchEvent(new KeyboardEvent("keydown", { key: "h", bubbles: true })));
  flushSync(() => text.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true })));
  expect(back).toHaveBeenCalledTimes(2);
  // With nothing over it there is nothing to give back.
  back.mockClear();
  draw({ mapOver: false });
  flushSync(() => text.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true })));
  expect(back).not.toHaveBeenCalled();
});
