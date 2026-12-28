// @vitest-environment happy-dom
import { createElement as h, useState } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { StudioAction, StudioItem, StudioPreview } from "../../../../shared/studio";
import { setLocale } from "@/lib/i18n";
import { ItemRow } from "./ItemRow";
import { NodeModal, type ModalStep } from "./NodeModal";
import { useItemChanges } from "./use-item-changes";

const item = (name: string, can: StudioAction[], more: Partial<StudioItem> = {}): StudioItem => ({ id: `bot:led/mcp/${name}`, holder: "bot:led", family: "mcp", name, meaning: "granted", origin: { kind: "inherited", from: "unit:pay" }, can, ...more });
const may = [{ op: "set_bot_servers", allowed: true }];
const preview = (mark: string, line: string): StudioPreview => ({ mark, confirm: true, lines: [line], shown: ["Leia o texto inteiro."], gains: [], losses: [], hidden: false, undoable: true });
let container: HTMLDivElement, root: Root, items: StudioItem[], calls: { path: string; body: { operations?: unknown[]; mark?: string } }[], answers: { status: number; body: unknown }[];

function Rows() {
  const changes = useItemChanges({ hold: () => () => {} });
  return h("ul", null, items.map((one) => h(ItemRow, { key: one.id, item: one, from: "Compras", ...changes(one) })));
}
const settle = async () => { for (let round = 0; round < 3; round++) { for (let turn = 0; turn < 40; turn++) await Promise.resolve(); await vi.advanceTimersByTimeAsync(0); flushSync(() => {}); } };
const act = async (work: () => void) => { flushSync(work); await settle(); };
const draw = (element: Parameters<Root["render"]>[0]) => act(() => root.render(element));
const button = (name: string) => [...document.querySelectorAll<HTMLElement>("button")].find((one) => !one.closest("[hidden]") && (one.getAttribute("aria-label") ?? one.textContent) === name);
const toggle = () => container.querySelector<HTMLButtonElement>("[role=switch]");
const press = (key: string) => act(() => { (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true })); });

beforeEach(() => {
  vi.useFakeTimers();
  setLocale("en");
  calls = []; answers = [];
  vi.stubGlobal("fetch", vi.fn(async (path: string, init?: RequestInit) => {
    // A refusal also reads the session again.
    if (!path.startsWith("/api/studio/")) return new Response("{}", { status: 200, headers: { "content-type": "application/json" } });
    calls.push({ path, body: JSON.parse(String(init?.body ?? "{}")) as (typeof calls)[number]["body"] });
    const { status, body } = answers.shift() ?? { status: 200, body: {} };
    return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  }));
  container = document.body.appendChild(document.createElement("div"));
  root = createRoot(container);
});
afterEach(() => { flushSync(() => root.unmount()); container.remove(); vi.useRealTimers(); vi.unstubAllGlobals(); });

describe("an item", () => {
  it("says where it came from, and has a switch only for who may use it", async () => {
    items = [item("estoque", may), item("fiscal", [{ op: "set_bot_servers", allowed: false, reason: "manages-bot" }]), item("notas.md", [], { family: "memory", origin: { kind: "own" } })];
    await draw(h(Rows));
    const rows = [...container.querySelectorAll("li")];
    expect(rows.map((row) => row.querySelector("[role=switch]") !== null)).toEqual([true, false, false]);
    expect(rows[0]!.textContent).toContain("Inherited from Compras");
    expect(rows[1]!.textContent).toContain("You don't manage this bot");
    expect(rows[2]!.textContent).toContain("Own");
  });

  it("is blocked at once, with an undo for ten seconds", async () => {
    items = [item("estoque", may)];
    await draw(h(Rows));
    expect(toggle()!.getAttribute("aria-checked")).toBe("true");
    answers = [{ status: 200, body: { change: "c1", undoable: true } }, { status: 200, body: {} }, { status: 200, body: { change: "c2", undoable: true } }];
    await act(() => toggle()!.click());
    expect(calls.map(({ path }) => path)).toEqual(["/api/studio/apply"]);
    expect(calls[0]!.body.operations).toEqual([{ op: "set_bot_servers", bot: "led", server: "estoque", blocked: true }]);
    await act(() => button("Undo")!.click());
    expect(calls[1]!.path).toBe("/api/studio/changes/c1/undo");
    await act(() => toggle()!.click());
    await act(() => { (document.activeElement as HTMLElement | null)?.blur(); });
    await vi.advanceTimersByTimeAsync(9_000);
    expect(button("Undo")).toBeDefined();
    await act(() => {});
    await vi.advanceTimersByTimeAsync(1_100);
    await settle();
    expect(button("Undo")).toBeUndefined();
  });

  it("is given back only after the server's preview, whole, and shows the new one when it changed", async () => {
    items = [item("estoque", may, { origin: { kind: "blocked" } })];
    await draw(h(Rows));
    expect(toggle()!.getAttribute("aria-checked")).toBe("false");
    answers = [{ status: 200, body: preview("m1", "Reads the stock.") }];
    toggle()!.focus();
    await act(() => toggle()!.click());
    expect(calls.map(({ path }) => path)).toEqual(["/api/studio/preview"]);
    expect(container.textContent).toContain("Reads the stock.");
    expect(container.textContent).toContain("Leia o texto inteiro.");
    answers = [{ status: 409, body: { error: "It changed since.", code: "changed", preview: preview("m2", "Reads and writes the stock.") } }, { status: 200, body: { change: "c1", undoable: true } }];
    await act(() => button("Apply")!.click());
    expect(container.textContent).toContain("Reads and writes the stock.");
    expect(container.querySelector("[role=alert]")!.textContent).toContain("It changed since.");
    await act(() => button("Apply")!.click());
    expect(calls.at(-1)!.body.mark).toBe("m2");
    expect(button("Apply")).toBeUndefined();
    expect(document.activeElement).toBe(toggle());
  });

  it("keeps what it was after a refusal, with the reason on the item, and gives up by Escape", async () => {
    items = [item("estoque", may), item("agenda", may, { origin: { kind: "blocked" } })];
    await draw(h(Rows));
    answers = [{ status: 403, body: { error: "You may not do this.", code: "denied" } }, { status: 200, body: preview("m1", "Reads the diary.") }];
    await act(() => toggle()!.click());
    const [first, second] = [...container.querySelectorAll("li")];
    expect(first!.textContent).toContain("You may not do this.");
    expect(second!.textContent).not.toContain("You may not do this.");
    expect(toggle()!.getAttribute("aria-checked")).toBe("true");
    await act(() => second!.querySelector<HTMLElement>("[role=switch]")!.click());
    expect(calls.map(({ path }) => path)).toEqual(["/api/studio/apply", "/api/studio/preview"]);
    expect(second!.textContent).toContain("Reads the diary.");
    await press("Escape");
    expect(second!.textContent).not.toContain("Reads the diary.");
  });

  it("asks when the server says that blocking needs a yes", async () => {
    items = [item("agenda", [{ op: "withdraw_resource", allowed: true }], { holder: "unit:pay", origin: { kind: "own" } })];
    await draw(h(Rows));
    answers = [{ status: 409, body: { error: "Confirm.", code: "confirm", preview: preview("m1", "Takes it from 3 bots.") } }, { status: 200, body: { change: "c1", undoable: true } }];
    await act(() => toggle()!.click());
    expect(container.textContent).toContain("Takes it from 3 bots.");
    expect(container.querySelector("[role=alert]")).toBeNull();
    await act(() => button("Apply")!.click());
    expect(calls.at(-1)!.body).toEqual({ operations: [{ op: "withdraw_resource", family: "mcp", name: "agenda", node: "unit:pay" }], mark: "m1" });
  });
});

describe("the modal of a node", () => {
  function Editor() {
    const [asked, setAsked] = useState(false), [open, setOpen] = useState(false);
    const steps: ModalStep[] = [
      { title: "prazos.md", body: h("textarea", { "aria-label": "text", defaultValue: "a" }), foot: h("button", { type: "button", onClick: () => setAsked(true) }, "Delete") },
      ...(asked ? [{ title: "Delete prazos.md?", body: h("p", null, "It cannot be brought back.") }] : []),
    ];
    return h("div", null, h("button", { type: "button", onClick: () => setOpen(true) }, "Edit"), open && h(NodeModal, { steps, onBack: () => setAsked(false), onClose: () => setOpen(false) }));
  }
  const dialogs = () => [...document.querySelectorAll<HTMLElement>("[role=dialog]")];
  const title = () => document.getElementById(dialogs()[0]!.getAttribute("aria-labelledby")!)!.textContent;

  it("asks in a step of its own, never in a second window, and Back finds the text and the focus as they were", async () => {
    await draw(h(Editor));
    button("Edit")!.focus();
    await act(() => button("Edit")!.click());
    const text = document.querySelector("textarea")!;
    text.value = "b";
    button("Delete")!.focus();
    await act(() => button("Delete")!.click());
    expect(dialogs()).toHaveLength(1);
    expect(title()).toBe("Delete prazos.md?");
    expect(dialogs()[0]!.contains(document.activeElement)).toBe(true);
    await act(() => button("Back")!.click());
    expect(title()).toBe("prazos.md");
    expect(document.querySelector("textarea")).toBe(text);
    expect(document.activeElement).toBe(button("Delete"));
    await act(() => button("Delete")!.click());
    await press("Escape");
    expect(title()).toBe("prazos.md");
    await press("Escape");
    expect(dialogs()).toHaveLength(0);
    expect(document.activeElement).toBe(button("Edit"));
  });

  it("is refused inside another", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const inner = h(NodeModal, { steps: [{ title: "in", body: null }], onClose: () => {} });
    const failed = vi.fn();
    const own = document.body.appendChild(document.createElement("div")), other = createRoot(own, { onUncaughtError: failed });
    flushSync(() => other.render(h(NodeModal, { steps: [{ title: "out", body: inner }], onClose: () => {} })));
    expect(failed).toHaveBeenCalled();
    other.unmount(); own.remove();
    vi.restoreAllMocks();
  });
});
