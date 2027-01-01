// @vitest-environment happy-dom
import { createElement as h } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import type { DemandAsk, DemandDetail, DemandOutline, DemandRow, DemandStatus } from "../../../../shared/demands";
import { setLocale } from "@/lib/i18n";
import { ApiError } from "@/state/api";

const api = vi.hoisted(() => vi.fn());
vi.mock("@/state/api", async (original) => ({ ...await original<typeof import("@/state/api")>(), api }));
let live: (frame: { kind: string }) => void = () => {};
vi.mock("@/lib/live-events", () => ({ listenLiveFrames: (on: { onFrame: typeof live }) => { live = on.onFrame; return () => {}; } }));
const { DemandBoard } = await import("./DemandBoard");

const row = (id: string, status: DemandStatus, more: Partial<DemandRow> = {}): DemandRow => ({ view: "all", id, label: "", status, owner: { id: "b1", name: "Stock" }, version: 3, title: `Title ${id}`, need: "", owes: "bot", reason: null, urgent: false, dueAt: null, nextCheckAt: null, createdAt: 1, updatedAt: 1, ...more });
const outline = (id: string, more: Partial<DemandOutline> & { status?: DemandStatus; title?: string; need?: string } = {}) => ({ view: "outline", id, label: "Refund", status: "waiting", owner: { id: "b1", name: "Stock" }, version: 1, ...more }) satisfies DemandOutline;
const detail = (id: string, status: DemandStatus, more: Partial<DemandDetail> & { asks?: DemandAsk[] } = {}): DemandDetail => ({ ...row(id, status), quote: "Count the lot", evidence: "", answer: null, requester: { kind: "person", name: "Ana" }, person: "Ana", parts: { open: 0, total: 0 }, links: [], events: [], ...more });

let container: HTMLDivElement, root: Root;
let open: unknown[], closed: unknown[], can: string[], opened: object | null, acted: (body: unknown) => unknown;
const settle = async () => { for (let i = 0; i < 6; i++) await new Promise((resolve) => setTimeout(resolve, 0)); flushSync(() => {}); };
const paths = () => api.mock.calls.map(([path]) => path as string);
const draw = async (focus: string | null = null) => { flushSync(() => root.render(h(DemandBoard, { focus, bots: [{ id: "b2", name: "Buyer" }] }))); await settle(); };
const button = (name: string) => [...document.querySelectorAll("button")].find((one) => one.textContent === name);
const press = async (name: string) => { flushSync(() => button(name)!.click()); await settle(); };
const card = (id: string) => document.querySelector<HTMLButtonElement>(`[data-demand="${id}"] > button`)!;
const column = (status: string) => document.querySelector(`[data-demand-column="${status}"]`)!;

beforeEach(() => {
  setLocale("en");
  open = [row("a", "active"), row("s", "stalled")];
  closed = [row("z", "done")];
  can = [];
  opened = detail("a", "active");
  acted = () => ({ demand: opened, can });
  api.mockReset().mockImplementation(async (path: string, init?: { method?: string; body?: string }) => {
    if (init?.method === "POST") return acted(JSON.parse(init.body!));
    if (/\/demands(\/mine)?\?/.test(path)) return path.includes("closed=1") ? { demands: closed, total: closed.length } : { demands: open, total: open.length };
    return { demand: opened, can };
  });
  container = document.body.appendChild(document.createElement("div"));
  root = createRoot(container);
});
afterEach(() => { flushSync(() => root.unmount()); container.remove(); });

it.each([[null, "/api/demands/mine?page=0"], ["person:p", "/api/demands/mine?page=0"], ["company", "/api/demands/mine?page=0"], ["bot:b1", "/api/bots/b1/demands?page=0"], ["unit:u1", "/api/org/units/u1/demands?page=0"]])("reads the board of what is in focus (%s)", async (focus, path) => {
  await draw(focus);
  expect(paths()).toEqual([path]);
});

it("puts each demand in the column of where it stands, and keeps what ended folded and unasked", async () => {
  await draw();
  expect(column("active").textContent).toContain("Title a");
  expect(column("stalled").textContent).toContain("Title s");
  expect(column("waiting").textContent).not.toContain("Title");
  expect(container.textContent).not.toContain("Title z");
  await press("Show ended");
  expect(paths()).toContain("/api/demands/mine?page=0&closed=1");
  expect(container.textContent).toContain("Title z");
});

it("says of one seen in outline only its kind and state, also to a screen reader", async () => {
  open = [outline("o", { title: "SECRET", need: "SECRET" })];
  await draw();
  expect(card("o").textContent).toContain("Refund");
  expect(container.innerHTML).not.toContain("SECRET");
});

it("opens one only by a click, and offers only what the server says may be done", async () => {
  open = [outline("o", { opens: true })];
  opened = detail("o", "authorization", { asks: [{ id: "k1", tool: "send_email", target: "ana@example.com" }] });
  can = ["authorize"];
  await draw();
  card("o").focus();
  card("o").dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
  await settle();
  expect(paths()).toHaveLength(1);
  flushSync(() => card("o").click());
  await settle();
  expect(paths().at(-1)).toBe("/api/demands/o");
  expect(document.body.textContent).toContain("send_email · ana@example.com");
  expect(button("Cancel demand")).toBeUndefined();
  let sent: unknown;
  acted = (body) => { sent = body; return { demand: detail("o", "active"), can: [] }; };
  await press("Authorize once");
  expect(sent).toEqual({ action: "authorize", version: 3, answer: "yes", ask: "k1" });
  expect(button("Authorize once")).toBeUndefined();
});

it("shows the new state after one that changed meanwhile, and does not repeat the action", async () => {
  can = ["close"];
  await draw();
  flushSync(() => card("a").click());
  await settle();
  acted = () => { opened = detail("a", "done"); can = []; throw new ApiError("It changed meanwhile.", 409); };
  await press("Finish");
  expect(api.mock.calls.filter(([, init]) => init?.method === "POST")).toHaveLength(1);
  expect(document.body.textContent).toContain("It changed meanwhile.");
  expect(button("Finish")).toBeUndefined();
});

it("keeps the card open, its refusal and what was typed when it moves to another column", async () => {
  can = ["answer", "close"];
  await draw();
  flushSync(() => card("a").click());
  await settle();
  const field = () => document.querySelector<HTMLTextAreaElement>('[data-demand="a"] textarea')!;
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(field(), "Half written");
  flushSync(() => field().dispatchEvent(new Event("input", { bubbles: true })));
  acted = () => { open = [row("a", "waiting", { version: 4 }), row("s", "stalled")]; opened = detail("a", "waiting", { version: 4 }); throw new ApiError("It changed meanwhile.", 409); };
  await press("Finish");
  await vi.waitFor(() => expect(column("waiting").contains(card("a"))).toBe(true));
  expect(card("a").getAttribute("aria-expanded")).toBe("true");
  expect(column("waiting").textContent).toContain("It changed meanwhile.");
  expect(field().value).toBe("Half written");
  // A narrow screen follows it, until the person picks another column.
  expect(column("waiting").className).not.toContain("max-md:hidden");
  flushSync(() => document.querySelector<HTMLButtonElement>('[data-demand-pick="stalled"]')!.click());
  expect(column("stalled").className).not.toContain("max-md:hidden");
});

it("opens what ended when a refused one went there, so the refusal is read", async () => {
  can = ["close"];
  await draw();
  flushSync(() => card("a").click());
  await settle();
  acted = () => { open = [row("s", "stalled")]; closed = [row("a", "done", { version: 4 })]; opened = detail("a", "done", { version: 4 }); can = []; throw new ApiError("It changed meanwhile.", 409); };
  await press("Finish");
  // The ended ones are asked for only now: two readings stand between the click and the card.
  await vi.waitFor(() => expect(card("a")?.getAttribute("aria-expanded")).toBe("true"));
  expect(document.body.textContent).toContain("It changed meanwhile.");
});

it("takes what it had read off the screen once the board says the person may only know of it", async () => {
  open = [row("a", "active")];
  opened = detail("a", "active", { evidence: "Forty units" });
  can = ["close"];
  await draw();
  flushSync(() => card("a").click());
  await settle();
  expect(document.body.textContent).toContain("Forty units");
  open = [outline("a", { status: "active", version: 3 })];
  live({ kind: "demands" });
  await settle();
  expect(document.body.textContent).not.toContain("Count the lot");
  expect(document.body.textContent).not.toContain("Forty units");
  expect(button("Finish")).toBeUndefined();
  // Not held either: it does not come back with the row.
  open = [row("a", "active")];
  live({ kind: "demands" });
  await settle();
  expect(document.body.textContent).not.toContain("Forty units");
});

it("takes what it had read off the screen when reading it again fails", async () => {
  opened = detail("a", "active", { evidence: "Forty units" });
  can = ["close"];
  await draw();
  flushSync(() => card("a").click());
  await settle();
  acted = () => { api.mockImplementationOnce(async () => { throw new ApiError("Not there.", 404); }); throw new ApiError("Not yours.", 403); };
  await press("Finish");
  expect(document.body.textContent).toContain("Not there.");
  expect(document.body.textContent).not.toContain("Count the lot");
  expect(document.body.textContent).not.toContain("Forty units");
  expect(button("Finish")).toBeUndefined();
});

it("does not read an open one again by itself: it says it changed, and reads on the click", async () => {
  await draw();
  flushSync(() => card("a").click());
  await settle();
  expect(document.body.textContent).not.toContain("This demand changed.");
  const read = () => paths().filter((path) => path === "/api/demands/a").length;
  expect(read()).toBe(1);
  open = [row("a", "active", { version: 4 })];
  opened = detail("a", "active", { version: 4, evidence: "Forty units" });
  live({ kind: "demands" });
  await settle();
  // Reading someone else's is written down under the reader's name: only what they ask for.
  expect(read()).toBe(1);
  expect(document.body.textContent).toContain("This demand changed.");
  expect(document.body.textContent).not.toContain("Forty units");
  await press("Refresh");
  expect(read()).toBe(2);
  expect(document.body.textContent).toContain("Forty units");
  expect(document.body.textContent).not.toContain("This demand changed.");
});

it("reads the board again when the server says demands changed", async () => {
  await draw();
  open = [row("n", "waiting")];
  live({ kind: "demands" });
  await settle();
  expect(column("waiting").textContent).toContain("Title n");
});

it("on a narrow screen shows one column at a time, chosen by keyboard", async () => {
  await draw();
  expect(column("active").className).not.toContain("max-md:hidden");
  expect(column("stalled").className).toContain("max-md:hidden");
  flushSync(() => document.querySelector<HTMLButtonElement>('[data-demand-pick="stalled"]')!.click());
  expect(column("stalled").className).not.toContain("max-md:hidden");
});

it("says on an ended one only that its person asked for no more, with nothing left to settle", async () => {
  open = [row("s", "stalled", { reason: "asked-to-stop", who: "Ana" })];
  closed = [row("z", "done", { reason: "asked-to-stop", who: "Bo" }), row("y", "cancelled", { reason: "asked-to-stop" })];
  await draw();
  await press("Show ended");
  expect(card("s").textContent).toContain("Ana asked not to receive messages any more. Settle it some other way, or close the demand.");
  expect(card("z").textContent).toContain("Bo asked not to receive more messages.");
  expect(card("y").textContent).toContain("The person asked not to receive more messages.");
  expect(card("z").textContent + card("y").textContent).not.toContain("Settle it");
});
