// @vitest-environment happy-dom
import { createElement as h } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi, type Mock } from "vitest";

import { setLocale } from "@/lib/i18n";
import { ApiError } from "@/state/api";
import { initialState, StoreContext, type Action, type AppState, type Bot, type Task } from "@/state/store";

const api = vi.hoisted(() => vi.fn());
vi.mock("@/state/api", async (original) => ({ ...await original<typeof import("@/state/api")>(), api }));
const { LineSessions } = await import("./LineSessions");

const task = (threadId: string, more: Partial<Task> = {}): Task => ({ threadId, title: threadId, createdAt: 1, busy: false, activity: "idle", ...more });
const bot = (more: Partial<Bot> = {}) => ({ id: "led", name: "Conciliador", threadId: "main", mainThreadId: "main", tasks: [task("main"), task("boletos"), task("contrato")], messages: [], ...more }) as unknown as Bot;
type Told = { status: string; blocked?: string | null; goal?: string; stale?: boolean };
const session = (thread: string, state: Told | null, endedAt: number | null = null) =>
  ({ thread, openedAt: 1, endedAt, outcome: null, state: state && { goal: "", done: [], pending: [], blocked: null, stale: false, at: 1, ...state } });

let container: HTMLDivElement, root: Root, dispatch: Mock<(action: Action) => void>, state: AppState;
let singleLine: boolean | undefined;
let lines: { id: string; mine?: boolean }[], sessions: ReturnType<typeof session>[], broken: Error | null;
const settle = async () => { for (let i = 0; i < 6; i++) await new Promise((resolve) => setTimeout(resolve, 0)); flushSync(() => {}); };
const draw = async (one = bot()) => {
  state = { ...initialState, bots: [one], config: { features: { singleLine } } as AppState["config"] };
  flushSync(() => root.render(h(StoreContext.Provider, { value: { state, dispatch } as never }, h(LineSessions, { botId: one.id }))));
  await settle();
};
const toggle = () => container.querySelector<HTMLButtonElement>("button[aria-expanded]");
const rows = () => [...container.querySelectorAll("li")];
const expand = () => flushSync(() => toggle()!.click());

beforeEach(() => {
  setLocale("en");
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  lines = [{ id: "theirs", mine: false }, { id: "own", mine: true }];
  sessions = [];
  broken = null;
  singleLine = true;
  api.mockReset().mockImplementation(async (path: string) => {
    if (broken) throw broken;
    const page = Number(/lines\?page=(\d+)$/.exec(path)?.[1] ?? NaN);
    if (!Number.isNaN(page)) return { lines: lines.slice(page * 2, page * 2 + 2), total: lines.length };
    if (path === "/api/bots/led/lines/own?limit=1") return { sessions };
    throw new Error(`unexpected ${path}`);
  });
  dispatch = vi.fn();
  container = document.body.appendChild(document.createElement("div"));
  root = createRoot(container);
});
afterEach(() => { flushSync(() => root.unmount()); container.remove(); vi.useRealTimers(); });

it("takes no room without work in progress: none, only idle conversations, only ended ones", async () => {
  await draw();
  expect(container.innerHTML).toBe("");
  sessions = [session("boletos", { status: "waiting" }), session("contrato", null), session("old", { status: "working" }, 5)];
  await draw(bot({ tasks: [task("main", { busy: true })] }));
  expect(container.innerHTML).toBe("");
});

it.each([false, undefined])("shows nothing and asks the server nothing while the single line is off (%s), and starts once it is on", async (off) => {
  singleLine = off;
  sessions = [session("boletos", { status: "working", goal: "Reconcile" })];
  await draw(bot({ tasks: [task("main"), task("boletos", { busy: true })] }));
  await vi.advanceTimersByTimeAsync(60_000);
  expect(container.innerHTML).toBe("");
  expect(api).not.toHaveBeenCalled();
  singleLine = true;
  await draw();
  expect(toggle()!.textContent).toContain("(1)");
});

it("counts what is in progress and tells the goal, where it stands and what holds it, and marks what is behind", async () => {
  sessions = [
    session("boletos", { status: "working", goal: "Reconcile the December slips" }),
    session("contrato", { status: "waiting", blocked: "approval", goal: "Renew the supplier contract", stale: true }),
    session("fila", { status: "queued", goal: "Index the new manuals" }),
    session("main", { status: "working", goal: "Front" }),
  ];
  await draw();
  expect(toggle()!.textContent).toContain("In progress (3)");
  expect(toggle()!.getAttribute("aria-expanded")).toBe("false");
  expect(rows()).toHaveLength(0);
  expand();
  expect(toggle()!.getAttribute("aria-expanded")).toBe("true");
  expect(rows().map((row) => row.querySelector("[data-goal]")!.textContent)).toEqual(["Reconcile the December slips", "Renew the supplier contract", "Index the new manuals"]);
  const [slips, contract, manuals] = rows().map((row) => row.textContent);
  expect(slips).toContain("Working");
  expect(slips).not.toContain("May be out of date");
  expect(contract).toContain("Waiting");
  expect(contract).toContain("Needs your approval");
  expect(contract).toContain("May be out of date");
  expect(manuals).toContain("In line");
});

it("leaves out the conversation on screen, and calls one with no goal yet by its title", async () => {
  sessions = [session("boletos", { status: "working", goal: "On screen" }), session("contrato", { status: "waiting", blocked: "question" })];
  await draw(bot({ threadId: "boletos", tasks: [task("main"), task("boletos"), task("contrato", { title: "Supplier contract" })] }));
  expand();
  expect(rows().map((row) => row.querySelector("[data-goal]")!.textContent)).toEqual(["Supplier contract"]);
});

it("opens the conversation of a session", async () => {
  sessions = [session("contrato", { status: "waiting", blocked: "question", goal: "Renew it" })];
  await draw();
  expand();
  const open = rows()[0]!.querySelector("button")!;
  expect(open.getAttribute("aria-label")).toBe("Open: Renew it");
  flushSync(() => open.click());
  expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({ type: "switchTask", botId: "led", threadId: "contrato" }));
});

it("finds the person's own line past the first page, and never opens another's", async () => {
  lines = [{ id: "a", mine: false }, { id: "b" }, { id: "own", mine: true }];
  sessions = [session("boletos", { status: "working", goal: "Reconcile" })];
  await draw();
  expect(toggle()).not.toBeNull();
  expect(api.mock.calls.map(([path]) => path)).toEqual(["/api/bots/led/lines?page=0", "/api/bots/led/lines?page=1", "/api/bots/led/lines/own?limit=1"]);
  lines = [{ id: "a", mine: false }];
  api.mockClear();
  flushSync(() => root.unmount());
  root = createRoot(container);
  await draw();
  expect(container.innerHTML).toBe("");
  expect(api).toHaveBeenCalledTimes(1);
});

it("says nothing when the server has no such line, and does not ask again", async () => {
  broken = new ApiError("missing", 404);
  await draw();
  expect(container.innerHTML).toBe("");
  await draw(bot({ tasks: [task("main"), task("boletos", { busy: true })] }));
  await vi.advanceTimersByTimeAsync(60_000);
  expect(api).toHaveBeenCalledTimes(1);
});

it("reads again as a conversation starts or stops and every ten seconds while any works, keeping what it has when a read fails", async () => {
  await draw();
  api.mockClear();
  await vi.advanceTimersByTimeAsync(60_000);
  expect(api, "nothing works, nothing is asked").not.toHaveBeenCalled();
  sessions = [session("boletos", { status: "working", goal: "Reconcile" })];
  await draw(bot({ tasks: [task("main"), task("boletos", { busy: true })] }));
  expect(toggle()!.textContent).toContain("(1)");
  broken = new Error("offline");
  await vi.advanceTimersByTimeAsync(10_000);
  await settle();
  expect(toggle()!.textContent).toContain("(1)");
  broken = null;
  sessions = [];
  await vi.advanceTimersByTimeAsync(10_000);
  await settle();
  expect(container.innerHTML).toBe("");
});

it("starts over with another bot", async () => {
  sessions = [session("boletos", { status: "working", goal: "Reconcile" })];
  await draw();
  expand();
  api.mockImplementation(() => new Promise(() => {}));
  await draw(bot({ id: "other", name: "Leitor" }));
  expect(container.innerHTML).toBe("");
});
