// @vitest-environment happy-dom
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";
import type { Routine, RoutineRun } from "@/lib/routines";
import { CONFIG_MATRIX, PROFILES } from "@/testing/bot-config-matrix";
import type { StudioView } from "../../../../shared/studio";
import { createStudioConfig, OpenNodeContext } from "../open/studio-config";

const fixture = vi.hoisted(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  return { state: {} as Record<string, unknown>, may: true as boolean | null, dispatch: vi.fn<(action: Record<string, unknown>) => void>(), again: vi.fn<() => void>() };
});
vi.mock("@/state/store-select", async (original) => ({ ...await original<typeof import("@/state/store-select")>(), useStoreDispatch: () => fixture.dispatch, useStoreSelector: (pick: (from: unknown) => unknown) => pick(fixture.state) }));
vi.mock("@/lib/use-permission", async (original) => ({ ...await original<typeof import("@/lib/use-permission")>(), useCan: (one: string) => one === "routines.create" ? fixture.may : true }));
vi.mock("@/state/reload-routines", () => ({ useReloadRoutines: () => fixture.again }));
vi.mock("../../RoutinesPage", () => ({ RoutineEditor: ({ routine, lockedBotId, onClose }: { routine?: Routine; lockedBotId?: string; onClose: () => void }) =>
  h("div", { "data-editor": routine?.id ?? "new", "data-of": lockedBotId }, h("button", { onClick: onClose }, "leave")) }));
import { RoutinesNode } from "./RoutinesNode";

const DAILY = { type: "daily", time: "08:00", weekdays: [1, 2, 3, 4, 5] } as unknown as Routine["schedule"];
const routine = (id: string, more: Partial<Routine> & { contentHidden?: true; authorName?: string } = {}): Routine => ({
  id, name: `Routine ${id}`, prompt: `Do ${id}`, target: "bot", botId: "led", runOn: "server", enabled: true, schedule: DAILY, durationMinutes: 30, nextRunAt: Date.now() + 3_600_000, createdAt: 1, updatedAt: 1, ...more,
} as unknown as Routine);
const run = (id: string, routineId: string, more: Partial<RoutineRun> = {}): RoutineRun => ({ id, routineId, routineName: routineId, botId: "led", target: "bot", runOn: "server", scheduledFor: 1_000, createdAt: 1_000, status: "completed", manual: false, output: `Said ${id}`, ...more } as unknown as RoutineRun);
const GIVEN = { mandate: { classes: ["write"], native: "refused", outside: "refuse" }, responsible: { name: "Ana", you: true }, able: { classes: true, native: true, botAsksFirst: false }, bot: "led" };
const VIEW = { version: "1", root: "company", places: [], links: [], unavailable: [], items: [], nodes: [{ id: "bot:led", kind: "bot", name: "Cotações", can: [] }] } as unknown as StudioView;

let host: HTMLDivElement, slot: HTMLDivElement, root: Root, calls: { method: string; path: string; body?: unknown }[], mandate: { body: unknown; status: number }, refuse: string | null;
const settle = () => act(async () => { for (let turn = 0; turn < 60; turn += 1) await Promise.resolve(); await new Promise((go) => setTimeout(go, 0)); });
const draw = async () => {
  await act(async () => root.render(h(OpenNodeContext.Provider, { value: { slot, side: undefined, config: createStudioConfig(), bring: () => {} } }, h(RoutinesNode, { bot: "bot:led", view: VIEW, hold: () => () => {}, reload: () => {} }))));
  await settle();
};
const row = (id: string) => host.querySelector<HTMLElement>(`[data-studio-row="${id}"]`);
const toggle = (id: string) => row(id)!.querySelector<HTMLButtonElement>("[role=switch]");
const named = (name: string, where: ParentNode = document) => [...where.querySelectorAll<HTMLButtonElement>("button")].find((one) => (one.getAttribute("aria-label") ?? one.textContent) === name);
const press = async (what: HTMLElement | null | undefined) => { await act(async () => what!.click()); await settle(); };
const wrote = () => calls.filter(({ method }) => method !== "GET").map(({ method, path, body }) => [method, path, body]);
const preview = () => host.querySelector("[data-studio-inline-preview]");
const notice = () => host.querySelector("[data-studio-field-notice]")?.textContent ?? "";
const card = () => slot.querySelector<HTMLElement>("[data-studio-reading]");

beforeEach(() => {
  setLocale("en");
  fixture.may = true; fixture.dispatch.mockReset(); fixture.again.mockReset();
  fixture.state = { bots: [{ id: "led", name: "Cotações", threadId: "t1", tasks: [], messages: [] }], routines: [], routineRuns: [], routinesLoadState: "ready", config: {} };
  fixture.dispatch.mockImplementation((action) => { if (action.type === "routinePatched") fixture.state = { ...fixture.state, routines: (fixture.state.routines as Routine[]).map((one) => one.id === (action.routine as Routine).id ? action.routine : one) }; });
  calls = []; mandate = { body: GIVEN, status: 200 }; refuse = null;
  vi.stubGlobal("fetch", vi.fn(async (path: string, init?: RequestInit) => {
    const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
    const method = init?.method ?? "GET", body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ method, path, body });
    if (path.endsWith("/mandate")) return reply(mandate.body, mandate.status);
    const id = /^\/api\/routines\/(.+)$/.exec(path)?.[1];
    if (id && method === "PATCH") return refuse ? reply({ error: refuse }, 403) : reply({ routine: { ...(fixture.state.routines as Routine[]).find((one) => one.id === id), ...body, updatedAt: 2 } });
    return reply({});
  }));
  host = document.body.appendChild(document.createElement("div")); slot = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); document.body.replaceChildren(); vi.unstubAllGlobals(); });

const has = (...routines: Routine[]) => { fixture.state.routines = routines; };

describe("the list", () => {
  it("tells each routine of this bot with its schedule, and nothing of another's", async () => {
    has(routine("a"), routine("b", { enabled: false }), routine("other", { botId: "b2" }));
    await draw();
    expect([...host.querySelectorAll("[data-studio-row]")].map((one) => one.getAttribute("data-studio-row"))).toEqual(["a", "b"]);
    expect(row("a")!.textContent).toContain("8:00");
    expect(row("b")!.textContent).toContain("Paused");
    expect(host.textContent).not.toContain("Routine other");
  });

  it("puts a word on what is held, failing or waiting for its bot", async () => {
    has(routine("held", { enabled: false, heldFor: "no_engine" }), routine("bad", { failureStreak: 3 }), routine("slow", { noStartStreak: 2 }), routine("odd", { warning: "The thread is gone." }));
    fixture.state.config = { heldBots: ["led"] };
    await draw();
    expect(row("held")!.textContent).toContain("none of your AI accounts is signed in");
    expect(row("bad")!.textContent).toContain("Recent consecutive failures: 3");
    expect(row("slow")!.textContent).toContain("did not start 2 runs in a row");
    expect(row("odd")!.textContent).toContain("The thread is gone.");
    expect(row("bad")!.textContent).toContain("Its bot is paused");
    expect(row("held")!.textContent).not.toContain("Its bot is paused");
  });

  it("says how the last run ended, leaving out one that only counts what was skipped", async () => {
    has(routine("a"));
    fixture.state.routineRuns = [run("r1", "a", { createdAt: 1, status: "failed", error: "No room" }), run("r2", "a", { createdAt: 5, status: "missed", skipped: { count: 2 } as never })];
    await draw();
    expect(row("a")!.textContent).toContain("Latest: Failed");
  });

  it("says when this bot has none, without opening the editor on its own", async () => {
    has(routine("other", { botId: "b2" }));
    await draw();
    expect(host.textContent).toContain("This bot has no routines yet");
    expect(document.querySelector("[data-editor]")).toBeNull();
  });

  it("does not tell a reading that failed, or that is still coming, as none", async () => {
    fixture.state.routinesLoadState = "error";
    await draw();
    expect(host.querySelector("[role=alert]")!.textContent).toContain("Couldn't refresh routines");
    expect(host.textContent).not.toContain("no routines");
    await press(named("Try again", host));
    expect(fixture.again).toHaveBeenCalledOnce();
    fixture.state.routinesLoadState = "loading";
    await draw();
    expect(host.querySelector("[role=status]")).not.toBeNull();
    expect(host.textContent).not.toContain("no routines");
    fixture.state = { ...fixture.state, routinesLoadState: "ready", config: { routinesUnreadable: true } };
    await draw();
    expect(host.textContent).toContain("could not be read");
    fixture.state = { ...fixture.state, config: {} };
    await draw();
    expect(host.textContent).toContain("This bot has no routines yet");
  });
});

describe("the switch", () => {
  it("turns one off at once, with an undo that turns it on again", async () => {
    has(routine("a"));
    await draw();
    await press(toggle("a"));
    expect(wrote()).toEqual([["PATCH", "/api/routines/a", { enabled: false }]]);
    await draw();
    expect(toggle("a")!.getAttribute("aria-checked")).toBe("false");
    await press(named("Undo", host));
    expect(wrote()[1]).toEqual(["PATCH", "/api/routines/a", { enabled: true }]);
  });

  it("shows what one may do by itself before turning it on", async () => {
    has(routine("a", { enabled: false }));
    await draw();
    await press(toggle("a"));
    expect(preview()!.textContent).toContain("Turn Routine a on?");
    expect(preview()!.textContent).toContain("By itself it may");
    expect(wrote()).toEqual([]);
    await press(named("Cancel", preview()!));
    expect(preview()).toBeNull();
    expect(wrote()).toEqual([]);
    await press(toggle("a"));
    await press(named("Apply", preview()!));
    expect(wrote()).toEqual([["PATCH", "/api/routines/a", { enabled: true }]]);
    expect(notice()).toContain("Routine a");
  });

  it("asks its responsible for a mandate when there is none, and does nothing when they give up", async () => {
    mandate.body = { ...GIVEN, mandate: null };
    has(routine("a", { enabled: false }));
    await draw();
    await press(toggle("a"));
    const dialog = document.querySelector("[role=dialog]")!;
    expect(dialog.getAttribute("aria-label")).toBe("What may “Routine a” do by itself?");
    await press(named("Cancel", dialog));
    expect(wrote()).toEqual([]);
    await press(toggle("a"));
    await press(document.querySelector<HTMLElement>("[role=dialog] input[type=radio]"));
    await press(named("Confirm"));
    expect(wrote().map(([method, path]) => [method, path])).toEqual([["PUT", "/api/automations/a/mandate"], ["PATCH", "/api/routines/a"]]);
  });

  it("says who answers for one that is somebody else's, without making up what it may do", async () => {
    mandate.body = { responsible: { name: "Ana", you: false } };
    has(routine("a", { enabled: false, contentHidden: true }));
    await draw();
    await press(toggle("a"));
    expect(preview()!.textContent).toContain("Ana");
    expect(preview()!.textContent).not.toContain("By itself it may");
    expect(preview()!.textContent).not.toContain("only reads and replies");
  });

  it("does not turn one on when what it may do could not be read", async () => {
    mandate = { body: { error: "down" }, status: 500 };
    has(routine("a", { enabled: false }));
    await draw();
    await press(toggle("a"));
    expect(preview()).toBeNull();
    expect(row("a")!.querySelector("[role=alert]")).not.toBeNull();
    expect(wrote()).toEqual([]);
  });

  it("turns one on straight away where there is no mandate to give", async () => {
    mandate = { body: { error: "no such automation" }, status: 404 };
    has(routine("a", { enabled: false }));
    await draw();
    await press(toggle("a"));
    expect(wrote()).toEqual([["PATCH", "/api/routines/a", { enabled: true }]]);
  });

  it("says why the server refused, and leaves the switch as it was", async () => {
    refuse = "Only Ana can turn this on.";
    has(routine("a"));
    await draw();
    await press(toggle("a"));
    expect(row("a")!.querySelector("[role=alert]")!.textContent).toContain("Only Ana can turn this on.");
    expect(toggle("a")!.getAttribute("aria-checked")).toBe("true");
    expect(named("Undo", host)).toBeUndefined();
  });

  it("is not there for one that is over", async () => {
    has(routine("a", { schedule: { type: "once", at: 1 } as never, nextRunAt: null }));
    await draw();
    expect(toggle("a")).toBeNull();
    expect(row("a")!.textContent).toContain("Finished");
  });
});

describe("reading and editing", () => {
  it("opens its text and its runs on the reading card, one run at a time", async () => {
    has(routine("a"));
    fixture.state.routineRuns = [run("r1", "a", { createdAt: 1, scheduledFor: 1 }), run("r2", "a", { createdAt: 9, scheduledFor: 9 }), run("x", "b")];
    await draw();
    await press(named("Routine a", row("a")!));
    expect(card()!.textContent).toContain("Do a");
    expect(card()!.querySelectorAll("[data-routine-run]").length).toBe(2);
    expect(card()!.textContent).not.toContain("Said r2");
    await press(card()!.querySelector<HTMLElement>("[data-routine-run=r2] button"));
    expect(card()!.textContent).toContain("Said r2");
    expect(card()!.textContent).not.toContain("Said r1");
  });

  it("goes from the card to the editor, which takes its place, over the map and not in it", async () => {
    has(routine("a"));
    await draw();
    await press(named("Routine a", row("a")!));
    await press(named("Edit", card()!));
    expect(card()).toBeNull();
    const editor = document.querySelector<HTMLElement>("[data-editor=a]")!;
    expect(editor.dataset.of).toBe("led");
    expect(host.contains(editor)).toBe(false);
    await press(named("leave", editor));
    expect(document.querySelector("[data-editor]")).toBeNull();
  });

  it("does not open one seen only in summary", async () => {
    has(routine("a", { contentHidden: true, authorName: "Ana" }));
    await draw();
    expect(named("Routine a", row("a")!)).toBeUndefined();
    expect(row("a")!.textContent).toContain("Ana");
  });

  it("closes the card of one that is gone", async () => {
    has(routine("a"));
    await draw();
    await press(named("Routine a", row("a")!));
    has();
    await draw();
    expect(card()).toBeNull();
  });

  it("makes a new one, and opens the calendar on this bot", async () => {
    await draw();
    await press(named("New routine", host));
    expect(document.querySelector<HTMLElement>("[data-editor=new]")!.dataset.of).toBe("led");
    await press(named("Open calendar", host));
    expect(fixture.dispatch).toHaveBeenCalledWith({ type: "showRoutines", section: "schedule", view: "calendar", botId: "led" });
  });
});

describe("the rows of the matrix", () => {
  const rows = CONFIG_MATRIX.filter(({ section }) => section === "Rotinas");
  it("has a case for each", () => expect(rows.map(({ id }) => id)).toEqual(["routines.list", "routines.switch", "routines.edit", "routines.runs", "routines.calendar"]));

  it.each(PROFILES)("offers %s what the server lets them do", async (who) => {
    const of = (id: string) => rows.find((one) => one.id === id)!;
    if (!of("routines.list").sees!.includes(who)) return;
    const reads = of("routines.runs").sees!.includes(who);
    has(routine("a", reads ? {} : { contentHidden: true }));
    fixture.state.routineRuns = reads ? [run("r1", "a")] : [];
    await draw();
    expect(toggle("a") !== null).toBe(of("routines.switch").changes!.includes(who));
    expect(named("New routine", host) !== undefined).toBe(of("routines.edit").changes!.includes(who));
    expect(named("Routine a", row("a")!) !== undefined).toBe(reads);
    expect(named("Open calendar", host) !== undefined).toBe(of("routines.calendar").sees!.includes(who));
  });

  it("without leave to make routines, only shows them", async () => {
    fixture.may = false;
    has(routine("a"));
    await draw();
    expect(toggle("a")).toBeNull();
    expect(named("New routine", host)).toBeUndefined();
    await press(named("Routine a", row("a")!));
    expect(named("Edit", card()!)).toBeUndefined();
  });
});
