// The person's own notes about a bot, in the Memory node (2026-12-27-87): they save as the person types.
// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import type { Bot } from "@/state/store";

vi.mock("@/state/store", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/state/store")>();
  return { ...original, useStore: () => ({ state: { ...original.initialState, config: {} }, dispatch: vi.fn() }) };
});

const { OwnNotes } = await import("./OwnNotes");
const { AUTOSAVE_MS } = await import("../../bot-panel/MemoryText");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const bot = (threadId: string, extra: Partial<Bot> = {}) => ({ id: "counsel", threadId, name: "Counsel", title: "", description: "", notifications: true, color: "green",
  unread: false, messages: [], modelSelection: { instanceId: "x", model: "x" }, ...extra }) as unknown as Bot;
const files: Record<string, string> = {};
let topics: { path: string }[] = [];
const asked: string[] = [];
const puts: Array<{ url: string; text: string; expectedHash?: string }> = [];
const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const hash = (text: string) => `h${text.length}:${text.split("\n").length}`;
let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  puts.length = 0;
  asked.length = 0;
  topics = [];
  for (const key of Object.keys(files)) delete files[key];
  files["MEMORY.md"] = "- Prefers short replies.\n";
  // The memory routes with their hash check: a save against a stale hash is a 409 with the file as it is now.
  vi.stubGlobal("fetch", vi.fn(async (input: string, init?: RequestInit) => {
    const url = new URL(input, "http://x");
    const path = url.searchParams.get("path") ?? "MEMORY.md";
    asked.push(url.pathname);
    if (init?.method === "PUT") {
      const body = JSON.parse(String(init.body)) as { path?: string; text: string; expectedHash?: string };
      const target = body.path ?? path;
      puts.push({ url: url.pathname, text: body.text, expectedHash: body.expectedHash });
      const current = files[target] ?? "";
      if (body.expectedHash !== hash(current)) return reply(409, { error: "conflict", current, currentHash: hash(current) });
      files[target] = body.text;
      return reply(200, { path: target, text: body.text, hash: hash(body.text), exists: true, overview: {} });
    }
    if (url.pathname.endsWith("/memory/mine")) return reply(200, { topics, logs: [] });
    const text = files[path] ?? "";
    return reply(200, { path, text, hash: hash(text), exists: path in files });
  }));
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const settle = () => act(async () => { for (let i = 0; i < 5; i += 1) await new Promise((resolve) => setTimeout(resolve, 0)); });
const show = async (shown: Bot) => {
  await act(async () => root.render(createElement(OwnNotes, { bot: shown, alone: true })));
  await settle();
};
const field = (scope: string) => host.querySelector<HTMLTextAreaElement>(`[data-memory-scope="${scope}"] textarea`);
const type = (scope: string, text: string) => act(() => {
  const element = field(scope)!;
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(element, text);
  element.dispatchEvent(new Event("input", { bubbles: true }));
});
const autosave = async () => {
  await act(async () => { vi.advanceTimersByTime(AUTOSAVE_MS + 10); });
  await settle();
};

it("shows Everywhere as plain text that saves itself", async () => {
  await show(bot("main"));
  expect(field("mine-counsel-0")?.value).toBe("- Prefers short replies.\n");
  await type("mine-counsel-0", "- Prefers short replies.\n- Works from Pune.\n");
  expect(puts).toEqual([]);
  await autosave();
  expect(puts).toEqual([{ url: "/api/bots/counsel/memory/mine/file", text: "- Prefers short replies.\n- Works from Pune.\n", expectedHash: hash("- Prefers short replies.\n") }]);
  expect(host.textContent).toContain("Saved");
});

it("lets what is on disk win when the bot wrote meanwhile", async () => {
  await show(bot("main"));
  files["MEMORY.md"] = "- Counterparty is Supermouse Ltd\n";
  await type("mine-counsel-0", "- Signing on Friday\n");
  await autosave();
  expect(puts).toHaveLength(1);
  expect(field("mine-counsel-0")?.value).toBe("- Counterparty is Supermouse Ltd\n");
  expect(files["MEMORY.md"]).toBe("- Counterparty is Supermouse Ltd\n");
});

it("says in the field that nothing is remembered yet", async () => {
  files["MEMORY.md"] = "";
  await show(bot("main"));
  expect(field("mine-counsel-0")?.placeholder).toBe("Nothing remembered here yet. Write anything you want it to know.");
});

it("says the notes did not load, and reads them again on request", async () => {
  const served = globalThis.fetch;
  let down = true;
  vi.stubGlobal("fetch", vi.fn(async (input: string, init?: RequestInit) => (down ? reply(500, { error: "no" }) : served(input, init))));
  await show(bot("main"));
  expect(field("mine-counsel-0")).toBeNull();
  down = false;
  await act(async () => host.querySelector("button[type=button]:not([aria-expanded])")!.dispatchEvent(new MouseEvent("click", { bubbles: true })));
  await settle();
  expect(field("mine-counsel-0")?.value).toBe("- Prefers short replies.\n");
});

it("saves an emptied topic as empty, and never touches the notes of a conversation", async () => {
  files["memory/food.md"] = "- Durian\n";
  topics = [{ path: "memory/food.md" }];
  await show(bot("main"));
  await type("mine-counsel-1", "");
  await autosave();
  expect(puts).toEqual([{ url: "/api/bots/counsel/memory/mine/file", text: "", expectedHash: hash("- Durian\n") }]);
  expect(asked.some((path) => path.includes("/memory/thread/"))).toBe(false);
});
