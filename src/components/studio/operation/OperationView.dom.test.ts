// @vitest-environment happy-dom
import { createElement as h } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { setLocale } from "@/lib/i18n";
import { ApiError } from "@/state/api";

const api = vi.hoisted(() => vi.fn());
vi.mock("@/state/api", async (original) => ({ ...await original<typeof import("@/state/api")>(), api }));
const { OperationView } = await import("./OperationView");

const line = (id: string, more: object = {}) => ({ id, origin: "contact", label: null, name: `Name ${id}`, mine: false, sessions: 1, status: "working", blocked: null, paused: false, taken: null, handedOn: [], since: 1, ...more });
let container: HTMLDivElement, root: Root, lines: Record<string, object[]>, opened: unknown[][];
const settle = async () => { for (let i = 0; i < 6; i++) await new Promise((resolve) => setTimeout(resolve, 0)); flushSync(() => {}); };
const paths = () => api.mock.calls.map(([path]) => path as string);
const draw = async (bots = ["a", "b"]) => {
  flushSync(() => root.render(h(OperationView, { bots: bots.map((id) => ({ id, name: `Bot ${id}` })), onOpen: (...args: unknown[]) => opened.push(args) })));
  await settle();
};
const rows = () => [...container.querySelectorAll<HTMLButtonElement>("[data-line] button")];

beforeEach(() => {
  setLocale("en");
  lines = { a: [line("1"), line("2", { taken: { by: "Ana", mine: false, at: 1 }, blocked: "approval" })], b: [] };
  opened = [];
  api.mockReset().mockImplementation(async (path: string) => {
    const [, bot, page] = /^\/api\/bots\/(\w+)\/lines\?page=(\d+)$/.exec(path) ?? [];
    if (!bot || !(bot in lines)) throw new ApiError("no", 404);
    return { lines: lines[bot]!.slice(+page! * 50, (+page! + 1) * 50), total: lines[bot]!.length };
  });
  container = document.body.appendChild(document.createElement("div"));
  root = createRoot(container);
});
afterEach(() => { flushSync(() => root.unmount()); container.remove(); });

it("draws exactly what the route gives, bot by bot, and skips a bot with no line or one it may not see", async () => {
  await draw(["a", "b", "hidden"]);
  expect(rows()).toHaveLength(2);
  expect(container.textContent).toContain("Name 1");
  expect(container.textContent).toContain("Needs your approval");
  expect(container.textContent).toContain("Ana");
  expect(container.textContent).not.toContain("Bot b");
  expect(container.textContent).not.toContain("Bot hidden");
});

it("asks for a line's detail at no time, and hands it over only on a click", async () => {
  await draw();
  for (const type of ["mouseover", "mouseenter", "focus"]) rows()[0]!.dispatchEvent(new MouseEvent(type, { bubbles: true }));
  rows()[0]!.focus();
  await settle();
  expect(paths().filter((path) => !/\/lines(\?page=|\/counts\?)/.test(path))).toEqual([]);
  expect(opened).toEqual([]);
  flushSync(() => rows()[0]!.click());
  expect(opened).toEqual([["a", "1"]]);
});

it("pages past fifty", async () => {
  lines = { a: Array.from({ length: 60 }, (_, i) => line(String(i))) };
  await draw(["a"]);
  expect(rows()).toHaveLength(50);
  flushSync(() => container.querySelector<HTMLButtonElement>('[data-panel-page="a"]')!.click());
  await settle();
  expect(rows()).toHaveLength(60);
});

it("says there is nothing when no bot gives a line", async () => {
  lines = { a: [] };
  await draw(["a"]);
  expect(container.textContent).toContain("No line of work to show");
});

it("shows a bot's counts only when the server answers them", async () => {
  await draw(["a"]);
  expect(container.querySelector("[data-line-counts]")).toBeNull();
  api.mockImplementation(async (path: string) => (path.includes("/counts") ? { counts: { total: { open: 2, done: 3, failed: 1 } } } : { lines: lines.a, total: lines.a!.length }));
  flushSync(() => root.unmount());
  root = createRoot(container);
  await draw(["a"]);
  expect(container.querySelector("[data-line-counts]")!.textContent).toContain("2 open, 3 done, 1 failed");
});

it("writes a line's date in the app's language, not the browser's", async () => {
  setLocale("pt-br");
  lines = { a: [line("1", { since: Date.UTC(2026, 11, 29, 12) })] };
  await draw(["a"]);
  expect(rows()[0]!.textContent).toContain("29/12/2026");
});
