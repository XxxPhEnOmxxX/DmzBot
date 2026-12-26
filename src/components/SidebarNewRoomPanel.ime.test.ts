// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Bot } from "@/state/store";

const fixture = vi.hoisted(() => ({ dispatch: vi.fn(), api: vi.fn() }));
vi.mock("@/state/store", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/state/store")>();
  return {
    ...original,
    api: fixture.api,
    useStore: () => ({ state: { ...original.initialState, bots: [bot], sections: ["Research"] }, dispatch: fixture.dispatch }),
  };
});
vi.mock("@/lib/analytics", () => ({ track: vi.fn() }));

import { NewRoomPanel } from "./SidebarNewRoomPanel";

const bot: Bot = {
  id: "ime-bot", threadId: "ime-thread", name: "Atlas", title: "", description: "",
  color: "blue", notifications: false, unread: false, busy: false, messages: [], section: "Research",
  modelSelection: { instanceId: "claude", model: "fake" },
};

let root: Root;
let host: HTMLDivElement;
beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  flushSync(() => root.unmount());
  host.remove();
  document.body.innerHTML = "";
  vi.clearAllMocks();
});

function press(target: Element, key: string, init: KeyboardEventInit = {}) {
  flushSync(() => target.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init })));
}

describe("New group chat panel", () => {
  function open() {
    const onClose = vi.fn();
    flushSync(() => root.render(createElement(NewRoomPanel, { onClose })));
    const atlas = document.querySelector<HTMLButtonElement>('[role="checkbox"][aria-label="Atlas"]')!;
    return { onClose, atlas };
  }

  it("asks only for the bots, starting on the first one", () => {
    const { atlas } = open();
    expect(document.querySelectorAll("input, textarea")).toHaveLength(0);
    expect(document.activeElement).toBe(atlas);
  });

  it("starts the chat with a name, who answers and a department taken from the bots", () => {
    const { onClose, atlas } = open();
    flushSync(() => atlas.click());
    flushSync(() => [...document.querySelectorAll("button")].find((button) => button.textContent?.startsWith("Create group chat"))!.click());
    expect(fixture.dispatch).toHaveBeenCalledWith({
      type: "createGroup", memberIds: [bot.id], name: "Atlas", section: "Research",
      setup: { bulletin: "", defaultResponder: { kind: "member", botId: bot.id } },
    });
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("closes on Escape", () => {
    const { onClose, atlas } = open();
    press(atlas, "Escape");
    expect(onClose).toHaveBeenCalledOnce();
  });
});
