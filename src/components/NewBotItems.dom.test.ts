// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const fixture = vi.hoisted(() => ({ manages: true as boolean | null }));
vi.mock("@/lib/use-permission", async (original) => ({ ...await original<object>(), useCan: () => fixture.manages }));
import { NewBotItems } from "./NewBotItems";

let container: HTMLDivElement, root: Root;
const onNewBot = vi.fn(), onClose = vi.fn();
beforeEach(() => { vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true); fixture.manages = true; onNewBot.mockClear(); onClose.mockClear(); container = document.createElement("div"); document.body.append(container); root = createRoot(container); });
afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.unstubAllGlobals(); });

const show = () => act(async () => root.render(createElement("div", { role: "menu" }, createElement(NewBotItems, { itemClass: "item", advanced: false, onClose, onNewBot }))));
const items = () => [...container.querySelectorAll("[role=menuitem]")].map((item) => item.textContent);

it("the ＋ menu has one New bot item, which closes the menu and makes the bot", async () => {
  await show();
  expect(items()).toEqual(["New bot"]);
  await act(async () => container.querySelector<HTMLElement>("[data-new-bot]")!.click());
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(onNewBot).toHaveBeenCalledExactlyOnceWith();
});

it("who makes bots and does not manage them can also choose its limits first; New bot stays one click", async () => {
  fixture.manages = false;
  await show();
  expect(items()).toEqual(["New bot", "New bot with limits…"]);
  await act(async () => container.querySelector<HTMLElement>("[data-new-bot-limits]")!.click());
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(onNewBot).toHaveBeenCalledExactlyOnceWith(true);
});

it("until the server says what the person may do, only New bot", async () => {
  fixture.manages = null;
  await show();
  expect(items()).toEqual(["New bot"]);
});
