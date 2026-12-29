// @vitest-environment happy-dom
import { createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { flushSync } from "react-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { StudioPreview } from "../../../shared/studio";
import { setLocale } from "@/lib/i18n";
import { publishLiveFrame, publishMissedFrames } from "@/lib/live-events";
import type { Drop, Move } from "@/lib/studio/drag";
import { MovePreview } from "./MovePreview";
import { NodeMenu } from "./NodeMenu";
import { UndoNotice } from "./UndoNotice";
import { useStudioChanges, type StudioChanges } from "./use-studio-changes";

const preview = (mark: string, more: Partial<StudioPreview> = {}): StudioPreview => ({ mark, confirm: true, lines: ["Puts Ana in Tax."], shown: [], gains: [], losses: [], hidden: false, undoable: true, ...more });
const move: Move = { kind: "move", unit: "unit:tax", allowed: true }, arrange: Drop = { kind: "arrange", parent: "unit:pay", after: null };
type Answer = { status: number; body: unknown };
let container: HTMLDivElement, root: Root, changes: StudioChanges, released: number, held: number;
let calls: { path: string; body: { operations?: unknown[]; mark?: string } }[], answers: (Answer | Promise<Answer>)[];

function Page() {
  changes = useStudioChanges({ hold: () => { held++; return () => { released++; }; } });
  return createElement("div", null,
    createElement("button", { id: "before" }, "map"),
    changes.asking && createElement(MovePreview, { ...changes.asking, name: "Ana", to: "Tax", onApply: changes.apply, onCancel: changes.cancel }),
    changes.notice && createElement(UndoNotice, { ...changes.notice, onUndo: changes.undo, onDone: changes.dismiss }));
}
const settle = async () => { for (let turn = 0; turn < 40; turn++) await Promise.resolve(); await vi.advanceTimersByTimeAsync(0); flushSync(() => {}); };
const act = async (work: () => void) => { flushSync(work); await settle(); };
const button = (name: string) => [...document.querySelectorAll<HTMLElement>("button, [role=menuitem]")].find((one) => (one.getAttribute("aria-label") ?? one.textContent) === name);
const dialog = () => document.querySelector<HTMLElement>("[role=dialog]");
const notice = () => document.querySelector<HTMLElement>("[data-studio-notice]");
const press = (key: string, on: Element = document.activeElement ?? document.body) => act(() => { on.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true })); });

beforeEach(() => {
  vi.useFakeTimers();
  setLocale("en");
  calls = [];
  answers = [];
  released = held = 0;
  vi.stubGlobal("fetch", vi.fn(async (path: string, init?: RequestInit) => {
    calls.push({ path, body: JSON.parse(String(init?.body ?? "{}")) as (typeof calls)[number]["body"] });
    const { status, body } = await (answers.shift() ?? { status: 200, body: {} });
    return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  }));
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  flushSync(() => root.render(createElement(Page)));
});
afterEach(() => {
  flushSync(() => root.unmount());
  container.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("arranging", () => {
  it("holds at once, with no question, and can be undone", async () => {
    answers = [{ status: 200, body: { change: "c1", undoable: true } }, { status: 200, body: {} }];
    await act(() => changes.drop("bot:a", arrange));
    expect(calls.map(({ path }) => path)).toEqual(["/api/studio/apply"]);
    expect(calls[0]!.body.mark).toBeUndefined();
    expect(dialog()).toBeNull();
    await act(() => button("Undo")!.click());
    expect(calls[1]!.path).toBe("/api/studio/changes/c1/undo");
    expect(notice()!.textContent).toContain("Undone");
    expect(button("Undo")).toBeUndefined();
  });
});

describe("moving to another unit", () => {
  it("asks for the preview and writes nothing", async () => {
    answers = [{ status: 200, body: preview("m1", { gains: [{ family: "mcp", meaning: "granted", text: "Gets the Bank tools." }], losses: [{ family: "app", meaning: "granted", text: "Loses Agenda." }], hidden: true, stays: "Its own things go along." }) }];
    await act(() => changes.drop("bot:a", move));
    expect(calls).toEqual([{ path: "/api/studio/preview", body: { operations: [{ op: "move_bot", bot: "a", group: "tax" }] } }]);
    for (const text of ["Puts Ana in Tax.", "Gets the Bank tools.", "Loses Agenda.", "Its own things go along.", "There are other effects you can't see."]) expect(dialog()!.textContent).toContain(text);
    expect(dialog()!.contains(document.activeElement)).toBe(true);
  });
  it("says of each gain and loss what it means, in words", async () => {
    const line = (meaning: "granted" | "routed" | "assigned", text: string) => ({ family: "x", meaning, text });
    answers = [{ status: 200, body: preview("m1", { gains: [line("assigned", "Coordinates Tax."), line("granted", "Gets the Bank tools.")], losses: [line("routed", "Loses the link.")] }) }];
    await act(() => changes.drop("bot:a", move));
    const said = [...dialog()!.querySelectorAll("section")].map((side) => [...side.querySelectorAll("[data-meaning]")].map((one) => [one.querySelector("h4")!.textContent!.split(":")[0], one.querySelector("li")!.textContent]));
    expect(said).toEqual([[["Granted", "Gets the Bank tools."], ["Assigned", "Coordinates Tax."]], [["Routed", "Loses the link."]]]);
  });
  describe("while someone else changes the organisation", () => {
    const studio = () => act(() => { publishLiveFrame({ kind: "studio" } as never); });
    const later = async () => { await vi.advanceTimersByTimeAsync(300); await settle(); };
    const asked = () => calls.filter(({ path }) => path === "/api/studio/preview").length;

    it("asks again, once for a burst, and the yes is to what is shown now", async () => {
      answers = [{ status: 200, body: preview("m1") }, { status: 200, body: preview("m2", { lines: ["Puts Ana in Tax, below Money."] }) }, { status: 200, body: { change: "c1", undoable: true } }];
      await act(() => changes.drop("bot:a", move));
      await studio(); await studio(); await later();
      expect(asked()).toBe(2);
      expect(dialog()!.textContent).toContain("Puts Ana in Tax, below Money.");
      expect(dialog()!.textContent).toContain("Something changed in the meantime.");
      await act(() => button("Apply")!.click());
      expect(calls.at(-1)).toMatchObject({ path: "/api/studio/apply", body: { mark: "m2" } });
    });
    it("says nothing when what it would do is the same, also after missed frames", async () => {
      answers = [{ status: 200, body: preview("m1") }, { status: 200, body: preview("m1") }];
      await act(() => changes.drop("bot:a", move));
      await act(() => publishMissedFrames()); await later();
      expect(asked()).toBe(2);
      expect(dialog()!.querySelector("[role=alert]")).toBeNull();
    });
    it("keeps the question with the reason when it may no longer be asked, and an earlier answer does not count", async () => {
      let first!: (value: Answer) => void;
      answers = [new Promise((resolve) => { first = resolve; }), { status: 200, body: preview("m2") }, { status: 403, body: { error: "You may not do this." } }];
      await act(() => changes.drop("bot:a", move));
      await studio(); await later();
      first({ status: 200, body: preview("m1", { lines: ["Old."] }) }); await settle();
      expect(dialog()!.textContent).not.toContain("Old.");
      await studio(); await later();
      expect(dialog()!.querySelector("[role=alert]")!.textContent).toContain("You may not do this.");
    });
    it("asks nothing with no question on the screen", async () => {
      await studio(); await later();
      expect(calls).toEqual([]);
    });
  });
  it("applies once however often it is pressed, with the mark of what was shown", async () => {
    answers = [{ status: 200, body: preview("m1") }, { status: 200, body: { change: "c1", undoable: true } }];
    await act(() => changes.drop("bot:a", move));
    await act(() => { button("Apply")!.click(); button("Apply")!.click(); });
    expect(calls.slice(1).map(({ path, body }) => [path, body.mark])).toEqual([["/api/studio/apply", "m1"]]);
    expect(dialog()).toBeNull();
    expect(notice()!.textContent).toContain("Puts Ana in Tax.");
  });
  it("says what is left to do in place of what was done, and stays until it is closed", async () => {
    const left = "The channel was removed. On the phone of the account, remove DmzBot.";
    answers = [{ status: 200, body: preview("m1") }, { status: 200, body: { change: "c1", undoable: false, notice: left } }];
    await act(() => changes.drop("bot:a", move));
    await act(() => button("Apply")!.click());
    expect([notice()!.textContent, notice()!.getAttribute("role")]).toEqual([left, "alert"]);
    await vi.advanceTimersByTimeAsync(60_000);
    flushSync(() => {});
    expect(notice()).not.toBeNull();
  });
  it("keeps what was done and Undo when the notice only repeats the preview", async () => {
    answers = [{ status: 200, body: preview("m1", { lines: ["Connects the units.", "It opens the way to Law."] }) }, { status: 200, body: { change: "c1", undoable: true, notice: "It opens the way to Law." } }];
    await act(() => changes.drop("bot:a", move));
    await act(() => button("Apply")!.click());
    expect(notice()!.textContent).toContain("Connects the units. It opens the way to Law.");
    expect(button("Undo")).toBeDefined();
  });
  it("shows the new preview of a 409 and asks again", async () => {
    answers = [{ status: 200, body: preview("m1") }, { status: 409, body: { error: "Something changed.", code: "changed", preview: preview("m2", { lines: ["Puts Ana in Tax, below Money."] }) } }, { status: 200, body: { change: "c1", undoable: true } }];
    await act(() => changes.drop("bot:a", move));
    await act(() => button("Apply")!.click());
    expect(dialog()!.textContent).toContain("Something changed.");
    expect(dialog()!.textContent).toContain("Puts Ana in Tax, below Money.");
    expect(calls).toHaveLength(2);
    await act(() => button("Apply")!.click());
    expect(calls[2]!.body.mark).toBe("m2");
  });
  it("is given up by Cancel and by Escape, and the focus goes back", async () => {
    for (const leave of [() => act(() => button("Cancel")!.click()), () => press("Escape")]) {
      document.getElementById("before")!.focus();
      answers = [{ status: 200, body: preview("m1") }];
      await act(() => changes.drop("bot:a", move));
      await leave();
      expect(dialog()).toBeNull();
      expect(document.activeElement?.id).toBe("before");
    }
    expect(calls.every(({ path }) => path === "/api/studio/preview")).toBe(true);
  });
  it("forgets a preview that arrives after it was given up", async () => {
    let answer!: (value: Answer) => void;
    answers = [new Promise((resolve) => { answer = resolve; })];
    await act(() => changes.drop("bot:a", move));
    await act(() => button("Cancel")!.click());
    answer({ status: 200, body: preview("m1") });
    await settle();
    expect(dialog()).toBeNull();
  });
  it("says why it is not possible, and sends nothing", async () => {
    await act(() => changes.drop("bot:a", { ...move, allowed: false, reason: "manages-group" }));
    expect(calls).toEqual([]);
    expect(notice()!.textContent).toContain("You don't manage this group");
  });
  it("says why the server refused the preview", async () => {
    answers = [{ status: 403, body: { error: "You may not do this.", code: "denied" } }];
    await act(() => changes.drop("bot:a", move));
    expect(dialog()).toBeNull();
    expect(notice()!.textContent).toContain("You may not do this.");
  });
  it("keeps the reading still until it is over", async () => {
    answers = [{ status: 200, body: preview("m1") }];
    await act(() => changes.drop("bot:a", move));
    expect([held, released]).toEqual([1, 0]);
    await act(() => button("Cancel")!.click());
    expect([held, released]).toEqual([1, 1]);
    answers = [{ status: 200, body: preview("m1") }];
    await act(() => changes.drop("bot:a", move));
    flushSync(() => root.render(null));
    expect([held, released]).toEqual([2, 2]);
  });
});

describe("undoing", () => {
  const applied = async () => { answers = [{ status: 200, body: { change: "c1", undoable: true } }]; await act(() => changes.drop("bot:a", arrange)); };
  it("is offered for ten seconds, and longer while someone is on it", async () => {
    await applied();
    await vi.advanceTimersByTimeAsync(9_000);
    expect(button("Undo")).toBeDefined();
    flushSync(() => button("Undo")!.focus());
    await vi.advanceTimersByTimeAsync(20_000);
    await settle();
    expect(button("Undo")).toBeDefined();
    flushSync(() => button("Undo")!.blur());
    await settle();
    await vi.advanceTimersByTimeAsync(10_001);
    await settle();
    expect(notice()).toBeNull();
  });
  it("says why when it is refused", async () => {
    await applied();
    answers = [{ status: 409, body: { error: "The groups changed since.", code: "stale" } }];
    await act(() => button("Undo")!.click());
    expect(notice()!.textContent).toContain("The groups changed since.");
    expect(button("Undo")).toBeUndefined();
  });
  it("says what it could not put back, and stays until it is closed", async () => {
    await applied();
    const left = "Ana is back in Payments.\nPayments has no coordinator: ask who manages it.";
    answers = [{ status: 200, body: { notice: left } }];
    await act(() => button("Undo")!.click());
    expect(notice()!.textContent).toContain(left);
    expect(notice()!.textContent).not.toContain("Undone");
    expect(notice()!.getAttribute("role"), "read out at once").toBe("alert");
    expect(button("Undo")).toBeUndefined();
    await vi.advanceTimersByTimeAsync(60_000);
    flushSync(() => {});
    expect(notice(), "is not taken away by the time").not.toBeNull();
    await act(() => button("Close")!.click());
    expect(notice()).toBeNull();
  });
  it("is not offered for what cannot be undone", async () => {
    answers = [{ status: 200, body: { change: "c1", undoable: false } }];
    await act(() => changes.drop("bot:a", arrange));
    expect(button("Undo")).toBeUndefined();
  });
});

describe("the menu of a node", () => {
  const dropped = vi.fn(), closed = vi.fn();
  const no: Move = { kind: "move", unit: "unit:lab", allowed: false, reason: "manages-group" };
  const open = (more: Partial<Parameters<typeof NodeMenu>[0]> = {}) => flushSync(() => root.render(createElement(NodeMenu, {
    at: { left: 10, top: 10 }, name: "Ana", up: null, down: arrange as never, across: null, destinations: [{ name: "Tax", level: 1, drop: move }, { name: "Trials", level: 2, drop: no }], onDrop: dropped, onClose: closed, ...more,
  })));
  beforeEach(() => { dropped.mockClear(); closed.mockClear(); });
  const items = () => [...document.querySelectorAll<HTMLElement>("[role=menuitem]")];

  it("arranges and moves by the keyboard", async () => {
    open();
    expect(items().map((one) => [one.textContent, one.getAttribute("aria-disabled")])).toEqual([["Move to…", null], ["Move up", "true"], ["Move down", null]]);
    expect(document.activeElement).toBe(items()[0]);
    await press("End");
    await act(() => (document.activeElement as HTMLElement).click());
    expect(dropped).toHaveBeenCalledWith(arrange);
    expect(closed).toHaveBeenCalled();
  });
  it("lists where to, and says why not where it may not", async () => {
    open();
    await act(() => button("Move to…")!.click());
    expect(items().map((one) => one.textContent)).toEqual(["Tax", "TrialsYou don't manage this group"]);
    await act(() => items()[1]!.click());
    expect(dropped).not.toHaveBeenCalled();
    await act(() => items()[0]!.click());
    expect(dropped).toHaveBeenCalledWith(move);
  });
  it("goes back from the list with Escape, and closes with the next", async () => {
    open();
    await act(() => button("Move to…")!.click());
    await press("Escape");
    expect(items()[0]!.textContent).toBe("Move to…");
    expect(closed).not.toHaveBeenCalled();
    await press("Escape");
    expect(closed).toHaveBeenCalled();
  });
  it("closes on a press outside, and leaves out what does not apply", async () => {
    open({ destinations: [], across: arrange as never });
    expect(items().map((one) => one.textContent)).toEqual(["Move up", "Move down", "Move to the other side"]);
    await act(() => { document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true })); });
    expect(closed).toHaveBeenCalled();
  });
});
