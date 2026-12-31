// @vitest-environment happy-dom
// The short window of a group's "+" hands what was chosen in it to the whole editor.
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";

vi.hoisted(() => { (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true; });
// The editor has its own tests; here it matters what it is opened with.
vi.mock("../NewBotDialog", () => ({ NewBotDialog: ({ readyBotId, unitId }: { readyBotId?: string; unitId?: string }) => h("div", { "data-editor": `${unitId} ${readyBotId ?? "none"}` }) }));
vi.mock("@/state/store-select", () => ({ useStoreDispatch: () => () => {} }));
vi.mock("@/lib/thread-preferences", () => ({ useShowThreads: () => true }));
vi.mock("@/lib/use-permission", () => ({ useCanCustomizeNewBot: () => false }));
vi.mock("@/state/api", () => ({ api: async (path: string) => path === "/api/bot-models"
  ? { models: [{ id: "new", kind: "plain" }, { id: "inbox", kind: "ready" }] }
  : { apps: [], mcp: [], born: { connected: ["web", "dmzbot-docs"], missing: [] } } }));
import { NewBotModal } from "./NewBotModal";

let host: HTMLDivElement, root: Root;
const settle = () => act(async () => { for (let turn = 0; turn < 40; turn += 1) await Promise.resolve(); });
beforeEach(async () => {
  setLocale("en");
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  await act(async () => root.render(h(NewBotModal, { unitId: "buy", unitName: "Compras", onClose: () => {} })));
  await settle();
});
afterEach(async () => { await act(async () => root.unmount()); document.body.replaceChildren(); });

const more = async () => {
  await act(async () => [...document.querySelectorAll("button")].find((one) => one.textContent === "More options")!.click());
  await settle();
  return document.querySelector("[data-editor]")!.getAttribute("data-editor");
};

it("opens the whole editor on the model chosen in the window", async () => {
  await act(async () => document.querySelector<HTMLInputElement>('input[value="inbox"]')!.click());
  await settle();
  expect(await more()).toBe("buy inbox");
});

it("names a built-in skill the model brings, and says under it who may switch it back on", () => {
  const rowOf = (id: string) => document.querySelector(`[data-new-bot-uses="${id}"]`)!.textContent;
  expect(rowOf("dmzbot-docs")).toContain("DmzBot docs skill");
  expect(rowOf("dmzbot-docs")).toContain("the bot's owner can switch it back on");
  expect(rowOf("web")).not.toContain("switch it back on");
});

it("opens it blank when no model was chosen", async () => {
  expect(await more()).toBe("buy none");
});
