// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import type { MessengerTriggerView } from "../../shared/messengers";

const fixture = vi.hoisted(() => ({ state: {} as Record<string, unknown>, dispatch: vi.fn(), sent: [] as { path: string; body?: { operations: Record<string, unknown>[]; mark?: string } }[], triggers: [] as unknown[], fails: undefined as number | undefined, followUp: undefined as ((path: string) => unknown) | undefined }));
vi.mock("@/state/store", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/state/store")>(),
  useStore: () => ({ state: fixture.state, dispatch: fixture.dispatch }),
}));
vi.mock("@/state/api", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/state/api")>(),
  api: async (path: string, init?: { body?: string }) => {
    fixture.sent.push({ path, ...(init?.body ? { body: JSON.parse(init.body) } : {}) });
    if (path === "/api/messengers" && fixture.fails) throw Object.assign(new Error("broken"), { status: fixture.fails });
    if (path === "/api/messengers") return { channels: [{ id: "c1", name: "Front desk", links: [{ id: "l1", to: { bot: "desk", name: "Desk" }, triggers: fixture.triggers }] }] };
    if (path === "/api/studio/preview") return { mark: "m1", confirm: JSON.parse(init!.body!).operations[0].on !== false, lines: ["It goes on."], shown: [] };
    if (path === "/api/studio/apply") return { change: null, undoable: false };
    if (path.startsWith("/api/automations")) return fixture.followUp?.(path) ?? { responsible: null };
    if (path.startsWith("/api/webhooks")) return { webhooks: [], attempts: [], ingress: { available: true } };
    return path.startsWith("/api/routines") ? { routines: [], runs: [] } : { channels: [], ingress: { available: true } };
  },
}));
vi.mock("@/lib/use-org-view", () => ({ useOrgView: () => null }));
vi.mock("@/lib/use-permission", () => ({ useCan: () => false }));
vi.mock("@/lib/thread-preferences", () => ({ useShowThreads: () => false }));
const { TriggersPage } = await import("./TriggersPage");
const asked_ = await import("@/lib/studio/asked");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const trigger = (id: string, more: Partial<MessengerTriggerView> = {}): MessengerTriggerView => ({
  id, kind: "word", name: `Leaks ${id}`, perPerson: 3, perGroup: 20, groups: [{ id: "g1", name: "Site" }], words: ["leak"], instructions: "Open a ticket.",
  state: "on", responsible: "Ana", day: 0, dropped: 0, revision: 2, can: { change: true, stop: true }, ...more,
});

let container: HTMLDivElement, root: Root;
const asked = vi.fn(() => true);
beforeEach(() => {
  fixture.dispatch.mockReset(); fixture.sent.length = 0; fixture.fails = undefined; fixture.followUp = undefined; asked.mockClear(); vi.stubGlobal("confirm", asked); window.confirm = asked; sessionStorage.clear();
  fixture.state = { hydrated: true, bots: [{ id: "desk", name: "Desk" }], selectedId: "", routines: [], webhooks: [], routineRuns: [], webhookAttempts: [], routinesLoadState: "ready" };
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); document.body.replaceChildren(); vi.unstubAllGlobals(); });

const show = async (...triggers: MessengerTriggerView[]) => {
  fixture.triggers = triggers;
  await act(async () => root.render(createElement(TriggersPage, { onBack: () => {}, onOpenRoom: () => {} })));
  await act(async () => {});
};
const row = (id: string) => container.querySelector<HTMLLIElement>(`[data-automation="${id}"]`)!;
const operations = () => fixture.sent.filter(({ path }) => path === "/api/studio/apply").map(({ body }) => [body!.operations[0], body!.mark]);
const click = (element: Element | null | undefined) => act(async () => { (element as HTMLElement).click(); });
const button = (text: string) => [...container.querySelectorAll("button")].find((one) => one.textContent?.trim() === text);

it("lists a trigger with its sentence and who answers for it, and no words or group name the server withheld", async () => {
  const { words: _words, instructions: _instructions, ...unmanaged } = trigger("t2", { groups: [{ id: "g1", name: null }], can: { change: false, stop: false } });
  await show(trigger("t1"), unmanaged);
  expect(row("t1").textContent).toContain("When someone writes “leak” in Site, Desk: Open a ticket.");
  expect(row("t1").textContent).toContain("Ana answers for it");
  expect(row("t2").textContent).toContain("one of the chosen words in a group you do not see");
  expect(row("t2").textContent).not.toContain("leak”");
  expect(row("t2").querySelector("[role=switch]"), "nothing to switch for who may not").toBeNull();
});

it("turns one on only once its responsible has said what it may do alone", async () => {
  await show(trigger("t1", { state: "off" }));
  await click(row("t1").querySelector("[role=switch]"));
  expect(fixture.sent.some(({ path }) => path === "/api/automations/t1/mandate")).toBe(true);
});

it("turns one off and on by the operation of the Studio, asking where the server says so", async () => {
  await show(trigger("t1"));
  await click(row("t1").querySelector("[role=switch]"));
  expect(operations()).toEqual([[{ op: "turn_trigger", trigger: "t1", revision: 2, on: false }, "m1"]]);
  expect(asked).not.toHaveBeenCalled();
  fixture.sent.length = 0;
  await show(trigger("t1", { state: "off", revision: 3 }));
  await act(async () => window.dispatchEvent(new Event("focus")));
  await click(row("t1").querySelector("[role=switch]"));
  expect(asked).toHaveBeenCalledWith(expect.stringContaining("It goes on."));
  expect(operations()).toEqual([[{ op: "turn_trigger", trigger: "t1", revision: 3, on: true }, "m1"]]);
});

it("does nothing when the yes is refused", async () => {
  asked.mockReturnValue(false);
  await show(trigger("t1", { state: "off" }));
  await click(row("t1").querySelector("[role=switch]"));
  expect(operations()).toEqual([]);
  asked.mockReturnValue(true);
});

it("has them in Pause all", async () => {
  await show(trigger("t1"), trigger("t2"), trigger("t3", { can: { change: false, stop: false } }));
  await click(button("Pause all"));
  await act(async () => {});
  expect(operations().map(([operation]) => (operation as { trigger: string }).trigger)).toEqual(["t1", "t2"]);
});

it("opens in the Studio, is taken over when paused, and is removed, with no run now and no edit", async () => {
  await show(trigger("t1", { state: "paused", why: "author-lacks-access", responsible: "Bo" }));
  await click(row("t1").querySelector("button"));
  const panel = () => container.querySelector("aside")!;
  expect(panel().textContent).toContain("Bo answers for it");
  expect([button("Run now"), button("Edit")]).toEqual([undefined, undefined]);
  const askedFor = vi.spyOn(asked_, "askStudioNode");
  await click(button("Open in Studio"));
  expect(askedFor).toHaveBeenCalledWith("channel:c1");
  expect(fixture.dispatch).toHaveBeenCalledWith({ type: "showStudio" });
  await click(button("Take over"));
  expect(operations()).toEqual([[{ op: "take_trigger", trigger: "t1", revision: 2 }, "m1"]]);
  fixture.sent.length = 0;
  await click(button("Delete"));
  expect(operations()).toEqual([[{ op: "remove_trigger", trigger: "t1", revision: 2 }, "m1"]]);
});

it("says the triggers could not be loaded when the server answers with an error, and nothing for a server without channels", async () => {
  fixture.fails = 500;
  await show();
  expect(container.querySelector("[data-load-failed]")).not.toBeNull();
  fixture.fails = 404;
  await act(async () => window.dispatchEvent(new Event("focus")));
  expect(container.querySelector("[data-load-failed]")).toBeNull();
});

it("says in the panel why one is paused for want of authority, once", async () => {
  const reason = "Paused: its author no longer has the permission to run it.";
  const times = () => container.querySelector("aside")!.textContent!.split(reason).length - 1;
  await show(trigger("t1", { state: "paused", why: "author-lacks-permission" }));
  await click(row("t1").querySelector("button"));
  await act(async () => {});
  expect(times(), "for who manages the channel and may not follow it").toBe(1);
  expect(button("Resume")).toBeDefined();

  fixture.followUp = (path) => path.endsWith("/mandate") ? { responsible: { name: "Ana", you: true } } : { events: [], pendings: [] };
  await act(async () => root.render(createElement(TriggersPage, { key: "again", onBack: () => {}, onOpenRoom: () => {} })));
  await act(async () => {});
  await click(row("t1").querySelector("button"));
  await act(async () => {});
  expect(times(), "with the follow-up, which already says it").toBe(1);
});

it("says on the trigger since when it no longer speaks in its group, what was seen and what to do", async () => {
  await show(trigger("t1", { silent: { at: Date.now(), saw: "connection", all: true } }), trigger("t2", { silent: { at: Date.now(), saw: "engine", all: false } }), trigger("t3"));
  const panel = () => container.querySelector("aside")!.textContent;
  await click(row("t1").querySelector("button"));
  expect(panel()).toMatch(/Stopped speaking in the group today.*used a connection.*make a new trigger/);
  await click(row("t2").querySelector("button"));
  expect(panel()).toMatch(/Stopped speaking in some of its groups today.*files, web or subagents/);
  await click(row("t3").querySelector("button"));
  expect(panel()).not.toContain("Stopped speaking");
});

it("says in the list and in the panel that a person answers for one whose responsible the reader does not see", async () => {
  await show(trigger("t1", { responsible: null, hiddenResponsible: true }), trigger("t2", { responsible: null }));
  expect(row("t1").textContent).toContain("A person answers for it");
  expect(row("t2").textContent).not.toContain("answers for it");
  await click(row("t1").querySelector("button"));
  expect(container.querySelector("aside")!.textContent).toContain("A person answers for it");
  await click(row("t2").querySelector("button"));
  expect(container.querySelector("aside")!.textContent).not.toContain("answers for it");
});
