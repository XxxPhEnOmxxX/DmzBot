// @vitest-environment happy-dom
// What the card of the groups says when its Undo is refused (2026-12-27-88).
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import type { Bot, Message } from "@/state/store";
import { StoreContext } from "@/state/store";
import { takeAskedChange, useAskedChange } from "@/lib/studio/asked";
import { ApprovalCard } from "./ApprovalCard";

let container: HTMLDivElement, root: Root, answer: { status: number; body: object };
beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn(async (path: string) => (path.endsWith("/undo")
    ? new Response(JSON.stringify(answer.body), { status: answer.status, headers: { "content-type": "application/json" } })
    : new Response("{}", { status: 200, headers: { "content-type": "application/json" } }))));
  container = document.body.appendChild(document.createElement("div"));
  root = createRoot(container);
});
afterEach(() => { flushSync(() => root.unmount()); container.remove(); vi.unstubAllGlobals(); });

it.each([
  ["what changed since", { error: '"Caixa" mudou de grupo depois, então não dá para desfazer isto aqui.', code: "changed-since" }],
  ["where to do it instead", { error: "Refaça a mudança na página dos grupos." }],
])("says %s, as the server put it", async (_what, body) => {
  answer = { status: 409, body };
  const message = { id: "m", role: "bot", kind: "options", at: 1, card: {
    title: "Groups changed", subtitle: "Why: Asked", options: [], requestId: "org-1", tool: "set_up_org", answered: "allow", autoApplied: true,
    orgRequest: { requestId: "org-1", botId: "b", threadId: "t", person: "me", reason: "Asked", operations: [], result: { state: "applied" }, undo: [{ op: "archive_group", group: "u" }] },
  } } as Message;
  flushSync(() => root.render(createElement(ApprovalCard, { bot: { id: "b", name: "Iris" } as never as Bot, message, threadId: "t" })));
  flushSync(() => [...container.querySelectorAll("button")].find((one) => one.textContent === "Undo")!.click());
  await vi.waitFor(() => expect(container.textContent).toContain(body.error));
  expect(container.textContent).not.toContain("Couldn't undo");
});

const late = (more: object) => ({ id: "m", role: "bot", kind: "options", at: 1, card: {
  title: "Groups changed", subtitle: "Why: Asked", options: [], requestId: "org-1", tool: "set_up_org", answered: "allow", autoApplied: true,
  orgRequest: { requestId: "org-1", botId: "b", threadId: "t", person: "me", reason: "Asked", operations: [], result: { state: "applied" }, change: "c7", undo: [], ...more },
} }) as Message;

it("leads to the line of the history once the server said it is too late to undo here", () => {
  const dispatch = vi.fn();
  let asked: string | null = null;
  const Asked = () => { asked = useAskedChange(); return null; };
  const show = (message: Message) => flushSync(() => root.render(createElement(StoreContext.Provider, { value: { state: {}, dispatch } as never },
    createElement(Asked), createElement(ApprovalCard, { bot: { id: "b", name: "Iris" } as never as Bot, message, threadId: "t" }))));
  const open = () => [...container.querySelectorAll("button")].find((one) => one.textContent === "Open in history");
  const undo = () => [...container.querySelectorAll("button")].find((one) => one.textContent === "Undo");
  // In time: Undo, and nothing about the history.
  show(late({}));
  expect(open()).toBeUndefined();
  expect(undo()).toBeDefined();
  // Late: a button that only refuses does not stay, and the way is the history.
  show(late({ undoLate: true }));
  expect(undo()).toBeUndefined();
  flushSync(() => open()!.click());
  expect(asked).toBe("c7");
  expect(dispatch).toHaveBeenCalledWith({ type: "showStudio" });
  takeAskedChange();
});

it("treats the card of the tool studio the same way once it is too late", () => {
  const show = (more: object) => flushSync(() => root.render(createElement(StoreContext.Provider, { value: { state: {}, dispatch: vi.fn() } as never },
    createElement(ApprovalCard, { bot: { id: "b", name: "Iris" } as never as Bot, threadId: "t", message: { id: "m", role: "bot", kind: "options", at: 1, card: {
      title: "Structure changed", subtitle: "Why: Asked", options: [], requestId: "studio-1", tool: "studio", answered: "allow", autoApplied: true,
      studioRequest: { requestId: "studio-1", botId: "b", threadId: "t", person: "me", reason: "Asked", operations: [], result: { state: "applied" }, change: "c7", undoable: true, ...more },
    } } as Message }))));
  const button = (words: string) => [...container.querySelectorAll("button")].find((one) => one.textContent === words);
  show({});
  expect([button("Undo") !== undefined, button("Open in history") !== undefined]).toEqual([true, false]);
  show({ undoLate: true });
  expect([button("Undo") !== undefined, button("Open in history") !== undefined]).toEqual([false, true]);
});
