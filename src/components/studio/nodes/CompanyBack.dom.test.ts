// @vitest-environment happy-dom
// On a phone, back closes a window of the company's node before it leaves the screen under it.
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";
import { phoneLayerBack, phoneLayerCount } from "@/lib/phone-layers";

const { request } = vi.hoisted(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  return { request: vi.fn() };
});
vi.mock("@/state/store", async (original) => {
  const store = await original<typeof import("@/state/store")>();
  return { ...store, api: request, useStore: () => ({ state: store.initialState, dispatch: () => {} }) };
});
import { GeneralContextDialog } from "../../GeneralContextDialog";
import { NewBotDialog } from "../../NewBotDialog";

let host: HTMLDivElement, root: Root, closed: number;
const onClose = () => { closed += 1; };
const settle = () => act(async () => { for (let turn = 0; turn < 40; turn += 1) await Promise.resolve(); });

beforeEach(() => {
  setLocale("en");
  closed = 0;
  request.mockReset();
  request.mockImplementation(async (path: string) => (path.startsWith("/api/general-context") ? { text: "Be brief.", updatedAt: 1, maxBytes: 24_000 } : {}));
  vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 200, headers: { "content-type": "application/json" } })));
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); document.body.replaceChildren(); vi.unstubAllGlobals(); });

it("closes the General instructions, asking first when the text was changed", async () => {
  await act(async () => root.render(h(GeneralContextDialog, { label: "General", onClose })));
  await settle();
  const before = phoneLayerCount();
  expect(before).toBe(1);
  const field = document.querySelector("textarea")!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(field, "Be long.");
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
  const ask = vi.fn(() => false);
  vi.stubGlobal("confirm", ask);
  await act(async () => phoneLayerBack());
  expect([ask.mock.calls.length, closed]).toEqual([1, 0]);
  ask.mockReturnValue(true);
  await act(async () => phoneLayerBack());
  expect(closed).toBe(1);
});

it("closes the defaults for new bots", async () => {
  await act(async () => root.render(h(NewBotDialog, { defaultsMode: true, onClose })));
  await settle();
  expect(phoneLayerCount()).toBe(1);
  await act(async () => phoneLayerBack());
  expect(closed).toBe(1);
});
