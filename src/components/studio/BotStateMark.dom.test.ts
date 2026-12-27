// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Bot, Message } from "@/state/store";
import { STUDIO_BOT_STATES, stateWord } from "@/lib/studio/bot-state";
import { enlargement, smallestScale } from "@/lib/studio/detail";
import { createHappenings, QUIET_AFTER_CONNECTING_MS, type Happening } from "@/lib/studio/happenings";
import { noteTurnEvent, resetTurnLive } from "@/state/turn-status";
import { interruptIpe, resetIpe } from "@/state/ipe-activity";
import { noteLiveReplyEvent, resetLiveReplies } from "@/state/live-reply";
import type { RuntimeEvent } from "../../../shared/runtime-events";
import { Balloon } from "./Balloon";
import { BotStateMark } from "./BotStateMark";
import { BotWatch } from "./BotWatch";

let root: Root, container: HTMLDivElement;
beforeEach(() => {
  vi.useFakeTimers();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => {
  flushSync(() => root.unmount());
  container.remove();
  resetTurnLive();
  resetLiveReplies();
  vi.useRealTimers();
});
const draw = (node: Parameters<Root["render"]>[0]) => { flushSync(() => root.render(node)); return container; };

it("tells no two states apart by colour alone, with the word or without it", () => {
  const shapes = STUDIO_BOT_STATES.map((state) => {
    const mark = draw(createElement(BotStateMark, { state, word: false }));
    expect(mark.querySelector("[role=img]")!.getAttribute("aria-label")).toBe(stateWord(state));
    return [...mark.querySelectorAll("svg *")].map((part) => part.outerHTML).join("");
  });
  expect(new Set(shapes).size).toBe(STUDIO_BOT_STATES.length);
  for (const state of STUDIO_BOT_STATES) {
    const mark = draw(createElement(BotStateMark, { state, word: true }));
    expect(mark.textContent).toBe(stateWord(state));
    expect(mark.querySelector("[role=img]")).toBeNull();
    expect(mark.querySelector("svg")!.getAttribute("aria-hidden")).toBe("true");
  }
});

const happening = (kind: Happening["kind"], text?: string): Happening => ({ botId: "payables", kind, at: 0, until: null, ...(text && { text }) });

it("says each happening in its own words", () => {
  const words = (one: Happening) => draw(createElement(Balloon, { happening: one, detail: 3 })).textContent;
  expect(words(happening("done"))).toBe("Done");
  expect(words(happening("needs-you"))).toBe("I need you");
  expect(words(happening("failed"))).toBe("I couldn't finish");
  expect(words(happening("handed", "Fiscal"))).toBe("Passed to Fiscal");
  expect(words(happening("reply", "Tudo conferido."))).toBe("Tudo conferido.");
  expect(words(happening("writing"))).toBe("");
  expect(container.querySelectorAll("[data-balloon=writing] i")).toHaveLength(3);
});

it("goes away below level 3, and stays out of the reading of the page", () => {
  for (const detail of [1, 2] as const) expect(draw(createElement(Balloon, { happening: happening("needs-you"), detail })).innerHTML).toBe("");
  const balloon = draw(createElement(Balloon, { happening: happening("needs-you"), detail: 3 })).querySelector<HTMLElement>("[data-balloon]")!;
  expect(balloon.getAttribute("aria-hidden")).toBe("true");
  expect(balloon.className).toContain("pointer-events-none");
});

it("comes in with no movement when motion is reduced, dots included", () => {
  const moving = [...draw(createElement(Balloon, { happening: happening("writing"), detail: 4 })).querySelectorAll<HTMLElement>("[class*=animate-]")];
  expect(moving.length).toBe(4);
  for (const element of moving) expect(element.className).toContain("motion-reduce:animate-none");
});

it("keeps 12 px on screen at the smallest zoom of its level, in a node drawn larger", () => {
  const size = (detail: 3 | 4) => parseFloat(draw(createElement(Balloon, { happening: happening("done"), detail })).querySelector("[data-balloon]")!.className.match(/text-\[(\d+)px\]/)![1]!);
  for (const detail of [3, 4] as const) expect(size(detail) * enlargement(detail) * smallestScale(detail)).toBeCloseTo(12, 6);
});

it("follows a turn from the live frames to the balloon", () => {
  const happenings = createHappenings(), told: string[] = [];
  happenings.connected(true);
  vi.advanceTimersByTime(QUIET_AFTER_CONNECTING_MS);
  let seq = 0;
  const send = (type: RuntimeEvent["type"], fields = {}) => flushSync(() => {
    const event = { type, eventId: `e${++seq}`, threadId: "t1", turnId: "one", ...fields } as RuntimeEvent;
    noteTurnEvent(event);
    noteLiveReplyEvent(event);
  });
  const bot = (over: Partial<Bot> = {}): Bot => ({ id: "payables", name: "Conciliador", threadId: "t1", tasks: [{ threadId: "t1", title: "Maio", createdAt: 1 }], messages: [], unread: false, ...over } as Bot);
  const onState = (_id: string, state: string) => { told.push(state); };
  const watch = (subject: Bot) => draw(createElement(BotWatch, { bot: subject, paused: false, happenings, onState }));
  const shown = () => happenings.get().map(({ kind, text }) => text ?? kind);

  watch(bot());
  send("turn.started");
  watch(bot({ busy: true }));
  send("content.delta", { streamKind: "assistant_text", delta: "Tudo conferido, ", itemId: "i1" });
  expect(shown()).toEqual(["writing"]);
  const reply = { id: "m1", role: "bot", kind: "text", at: 1, text: "Tudo conferido, 12 títulos.\nDetalhes abaixo." } as Message;
  send("turn.completed", { ok: true, completionSucceeded: true });
  watch(bot({ messages: [reply] }));
  expect(shown()).toEqual(["Tudo conferido, 12 títulos."]);
  expect(told).toEqual(["ready", "thinking", "writing", "working", "done"]);

  flushSync(() => { interruptIpe("t1"); });
  send("turn.started", { turnId: "two" });
  watch(bot({ busy: true, messages: [reply] }));
  flushSync(() => { interruptIpe("t1"); });
  vi.advanceTimersByTime(10_000);
  watch(bot({ messages: [reply, { ...reply, id: "m2", text: "Pela metade" }] }));
  expect(shown()).toEqual([]);

  flushSync(() => root.render(null));
  expect(happenings.get()).toEqual([]);
  flushSync(() => { resetIpe(true); });
});

