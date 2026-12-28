// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { SIDEBAR_DENSITY_KEY, SIDEBAR_WIDTH_KEY } from "../sidebar-preferences";
import { BOT_LIST_OPEN_KEY, forgetBotListOpen, useBotListOpen } from "./bot-list-open";

vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
let root: Root, seen: Array<[boolean, (open: boolean) => void]>;
function Reader({ at }: { at: number }) { seen[at] = useBotListOpen(); return null; }
const show = () => act(() => root.render([0, 1].map((at) => createElement(Reader, { key: at, at }))));
beforeEach(() => { localStorage.clear(); forgetBotListOpen(); seen = []; root = createRoot(document.createElement("div")); });
afterEach(() => { act(() => root.unmount()); vi.restoreAllMocks(); });

it("comes closed the first time, whatever the old sidebar was left at", () => {
  localStorage.setItem(SIDEBAR_WIDTH_KEY, "360");
  localStorage.setItem(SIDEBAR_DENSITY_KEY, "comfortable");
  show();
  expect(seen.map(([open]) => open)).toEqual([false, false]);
});

it("says the same everywhere on the page, and keeps the choice for the next visit", () => {
  show();
  act(() => seen[0]![1](true));
  expect(seen.map(([open]) => open)).toEqual([true, true]);
  forgetBotListOpen();
  show();
  expect(seen[0]![0], "read again, as a new page does").toBe(true);
  act(() => seen[1]![1](false));
  expect([seen[0]![0], localStorage.getItem(BOT_LIST_OPEN_KEY)]).toEqual([false, null]);
});

it("follows the choice made in another tab", () => {
  show();
  localStorage.setItem(BOT_LIST_OPEN_KEY, "1");
  act(() => { window.dispatchEvent(new StorageEvent("storage", { key: BOT_LIST_OPEN_KEY, storageArea: localStorage })); });
  expect(seen[0]![0]).toBe(true);
});

it("still opens and closes where the browser keeps nothing", () => {
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("blocked"); });
  vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("blocked"); });
  show();
  act(() => seen[0]![1](true));
  expect(seen[1]![0]).toBe(true);
});
