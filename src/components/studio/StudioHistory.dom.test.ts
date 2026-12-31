// @vitest-environment happy-dom
// The history of the structure in the Studio (2026-12-27-88, T16).
import { createElement as h } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";
import { askStudioChange } from "@/lib/studio/asked";
import type { StudioTree } from "@/lib/studio/tree";
import type { StudioHistoryRow } from "../../../shared/studio-history";
import { useHistoryView } from "./history-view";
import { StudioHistory } from "./StudioHistory";

const row = (id: string, more: Partial<StudioHistoryRow> = {}): StudioHistoryRow => ({ id, at: Date.UTC(2026, 11, 29, 14), by: "Carla", via: "screen", lines: [`Change ${id}.`], undoable: true, ...more });
const PREVIEW = { lines: ["Quotes goes back to Purchasing."], shown: [], confirm: true, gains: [], losses: [], hidden: false, undoable: false, mark: "m1" };
let asked: { method: string; path: string; body?: unknown }[], pages: Record<string, { rows: StudioHistoryRow[]; next?: string }>, replies: Record<string, { status: number; body: unknown }>;
let container: HTMLDivElement, root: Root;
const onGo = vi.fn();
const settle = async () => { for (let i = 0; i < 6; i++) await new Promise((resolve) => setTimeout(resolve, 0)); flushSync(() => {}); };
const open = async (node?: { id: string; name: string }, change?: string) => { flushSync(() => root.render(h(StudioHistory, { node, change, onGo }))); await settle(); };
const text = () => document.body.textContent ?? "";
const rowOf = (id: string) => container.querySelector<HTMLElement>(`[data-change='${id}']`)!;
const button = (name: string, within: ParentNode = document) => [...within.querySelectorAll("button")].find((one) => one.getAttribute("aria-label") === name || one.textContent?.trim() === name);
const press = async (name: string, within?: ParentNode) => {
  const found = button(name, within);
  expect(found, name).toBeTruthy();
  flushSync(() => { found!.focus(); found!.click(); });
  await settle();
};
const dialog = () => document.querySelector<HTMLElement>("[role=dialog]");

beforeEach(() => {
  setLocale("en");
  asked = []; replies = {}; onGo.mockReset();
  pages = { "": { rows: [row("c1", { node: "bot:quotes" }), row("c2", { via: "bot", bot: "Helper", by: null, undoable: false, lines: ["A team was made.", "It uses the ERP."] })], next: "c2" }, c2: { rows: [row("c3", { undone: { at: Date.UTC(2026, 11, 29, 15), by: "Ana" } })] } };
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input), "http://x"), method = init?.method ?? "GET";
    asked.push({ method, path: url.pathname + url.search, ...(init?.body ? { body: JSON.parse(String(init.body)) } : {}) });
    const reply = replies[url.pathname] ?? { status: 200, body: url.pathname === "/api/studio/changes" ? pages[url.searchParams.get("before") ?? ""] : url.pathname.endsWith("/preview") ? PREVIEW : {} };
    return new Response(JSON.stringify(reply.body), { status: reply.status, headers: { "content-type": "application/json" } });
  }));
  container = document.body.appendChild(document.createElement("div"));
  root = createRoot(container);
});
afterEach(() => { root.unmount(); container.remove(); vi.unstubAllGlobals(); });

it("lists each change with its sentences, who did it where seen, and by which way", async () => {
  await open();
  expect(rowOf("c1").textContent).toContain("Carla");
  expect(rowOf("c1").textContent).toContain("on the screen");
  expect(rowOf("c2").textContent).toContain("through the bot Helper");
  expect(rowOf("c2").textContent).toContain("It uses the ERP.");
  expect(button("Undo", rowOf("c2"))).toBeUndefined();
  expect(rowOf("c2").textContent).toContain("can't be undone");
});

it("brings the older ones when asked, and says who undid one", async () => {
  await open();
  await press("See older");
  expect(rowOf("c3").textContent).toContain("Undone by Ana");
  expect(button("Undo", rowOf("c3"))).toBeUndefined();
  expect(button("See older")).toBeUndefined();
});

it("is filtered by the node in focus, with a way out, and leads to the node of a row", async () => {
  await open({ id: "bot:quotes", name: "Quotes" });
  expect(asked[0]!.path).toBe("/api/studio/changes?node=bot%3Aquotes");
  expect(text()).toContain("Only the changes of Quotes");
  await press("See every change");
  expect(asked.at(-1)!.path).toBe("/api/studio/changes");
  await press("See on the map", rowOf("c1"));
  expect(onGo).toHaveBeenCalledWith("bot:quotes");
});

it("shows what undoing does and writes nothing before the yes, then says what could not be put back", async () => {
  await open();
  await press("Undo", rowOf("c1"));
  expect(dialog()!.textContent).toContain("Quotes goes back to Purchasing.");
  expect(asked.some(({ path }) => path.endsWith("/undo"))).toBe(false);
  replies["/api/studio/changes/c1/undo"] = { status: 200, body: { notice: "One key could not be put back." } };
  await press("Undo", dialog()!);
  expect(asked.find(({ path }) => path.endsWith("/undo"))).toEqual({ method: "POST", path: "/api/studio/changes/c1/undo", body: { mark: "m1" } });
  expect(dialog()).toBeNull();
  expect(text()).toContain("One key could not be put back.");
});

it("says the server's reason when it refuses, with nothing to say yes to", async () => {
  replies["/api/studio/changes/c1/preview"] = { status: 409, body: { error: "Something you can't see changed since, so this can't be undone here.", code: "changed" } };
  await open();
  await press("Undo", rowOf("c1"));
  expect(dialog()!.textContent).toContain("Something you can't see changed since");
  expect(dialog()!.textContent).not.toContain("Checking");
  expect(button("Undo", dialog()!)).toBeUndefined();
  await press("Close", dialog()!);
  expect(dialog()).toBeNull();
});

it("says when nothing loaded and when there is nothing", async () => {
  replies["/api/studio/changes"] = { status: 500, body: { error: "x" } };
  await open();
  expect(button("Try again")).toBeTruthy();
  delete replies["/api/studio/changes"];
  pages[""] = { rows: [] };
  await press("Try again");
  expect(text()).toContain("No change to show");
});

it("takes the person to the line asked for, past the filter and the first page", async () => {
  await open({ id: "bot:quotes", name: "Quotes" }, "c3");
  expect(asked.every((one) => !one.path.includes("node="))).toBe(true);
  expect(document.activeElement).toBe(rowOf("c3"));
  expect(rowOf("c3").getAttribute("aria-current")).toBe("true");
});

it("shows the list as it is when the line asked for is not one the person reads", async () => {
  await open(undefined, "gone");
  expect(rowOf("c1")).toBeTruthy();
  expect(container.querySelector("[aria-current]")).toBeNull();
});

it("opens by itself on the line another screen asked for, and forgets it once left", async () => {
  let toggle!: ReturnType<typeof useHistoryView>["toggle"];
  const Studio = () => { const history = useHistoryView({ nodes: new Map() } as unknown as StudioTree, null); toggle = history.toggle; return history.view; };
  askStudioChange("c3");
  flushSync(() => root.render(h(Studio)));
  await settle();
  expect(document.activeElement).toBe(rowOf("c3"));
  flushSync(() => toggle.set(false));
  flushSync(() => toggle.set(true));
  await settle();
  expect(container.querySelector("[aria-current]")).toBeNull();
});
