// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { NewBotItems } from "./NewBotItems";

let container: HTMLDivElement, root: Root;
const onNewBot = vi.fn(), onClose = vi.fn();
beforeEach(() => { vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true); onNewBot.mockClear(); onClose.mockClear(); container = document.createElement("div"); document.body.append(container); root = createRoot(container); });
afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.unstubAllGlobals(); });

it("the ＋ menu has one New bot item, which closes the menu and makes the bot", async () => {
  await act(async () => root.render(createElement("div", { role: "menu" }, createElement(NewBotItems, { itemClass: "item", advanced: false, onClose, onNewBot }))));
  expect([...container.querySelectorAll("[role=menuitem]")].map((item) => item.textContent)).toEqual(["New bot"]);
  await act(async () => container.querySelector<HTMLElement>("[data-new-bot]")!.click());
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(onNewBot).toHaveBeenCalledTimes(1);
});
