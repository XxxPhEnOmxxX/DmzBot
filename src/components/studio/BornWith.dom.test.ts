// @vitest-environment happy-dom
// "More options" of the group's "+": what the bot would be born connected to, each one to take out before it is made.
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { BotCreationDraft, EMPTY_BOT_DEFAULTS } from "@/lib/bot-creation-draft";
import { setLocale } from "@/lib/i18n";

vi.hoisted(() => { (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true; });
vi.mock("@/state/api", () => ({ api: async (path: string) => path === "/api/bot-models"
  ? { models: [{ id: "new", connections: ["web", "email", "computer"] }] }
  : { born: { connected: ["web", "email"], missing: [{ item: "computer" }] } } }));
import { BornWith } from "./BornWith";

let host: HTMLDivElement, root: Root, draft: BotCreationDraft;
const settle = () => act(async () => { for (let turn = 0; turn < 40; turn += 1) await Promise.resolve(); });
const draw = () => act(async () => root.render(h(BornWith, { draft, unitId: "buy" })));
beforeEach(async () => {
  setLocale("en");
  draft = new BotCreationDraft(EMPTY_BOT_DEFAULTS, () => {});
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  await draw();
  await settle();
});
afterEach(async () => { await act(async () => root.unmount()); document.body.replaceChildren(); });

const box = (id: string) => host.querySelector<HTMLInputElement>(`[data-born-with="${id}"]`)!;

it("offers each connection the bot would be born with, and keeps what was asked and missing when one is taken out", async () => {
  expect([...host.querySelectorAll("[data-born-with]")].map((one) => one.getAttribute("data-born-with"))).toEqual(["web", "email"]);
  await act(async () => box("web").click());
  await draw();
  expect(box("web").checked).toBe(false);
  expect(draft.left).toEqual({ model: "new", connections: ["email", "computer"] });
  await act(async () => box("web").click());
  await draw();
  expect(draft.left).toEqual({ model: "new", connections: ["web", "email", "computer"] });
});
