// @vitest-environment happy-dom
// The follow-up of unattended work on the Automations screen (2026-12-14-28): what was refused or waits, who answers it,
// the "needs me" filter and the take-over of one paused for want of authority.
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Bot } from "@/state/store";

const fixture = vi.hoisted(() => ({
  state: {} as Record<string, unknown>,
  dispatch: vi.fn(),
  api: vi.fn(async (..._args: unknown[]) => ({}) as unknown),
}));
vi.mock("@/state/store", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/state/store")>(),
  useStore: () => ({ state: fixture.state, dispatch: fixture.dispatch }),
  api: (...args: unknown[]) => fixture.api(...args),
}));
vi.mock("@/lib/thread-preferences", () => ({ useShowThreads: () => false }));

const { AutomationPanel } = await import("./AutomationPanel");
const { TriggersPage } = await import("../TriggersPage");
const { automationsFrom } = await import("@/lib/automations");

const now = Date.now();
const bot = { id: "bot-a", name: "Scout", threadId: "thread-a", hidden: false, messages: [] } as unknown as Bot;
const hook = (id: string, name: string, extra: Record<string, unknown> = {}) =>
  ({ id, endpointId: `wh_${id}`, name, prompt: "Post the totals.", botId: "bot-a", runOn: "computer", enabled: true, createdAt: now, updatedAt: now, deliveryCount: 0, ...extra });

let root: Root | null = null;
let container: HTMLElement;
function mount(element: ReturnType<typeof createElement>) {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  flushSync(() => root!.render(element));
  return container;
}
const buttons = (label: string) => [...container.querySelectorAll("button")].filter((one) => one.textContent?.trim() === label);
const button = (label: string) => {
  const found = buttons(label)[0];
  if (!found) throw new Error(`no ${label} button in ${container.textContent}`);
  return found;
};
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const calls = (method: string, path: string) => fixture.api.mock.calls.filter(([url, init]) => url === path && ((init as RequestInit | undefined)?.method ?? "GET") === method);

const waiting = (mine: boolean) => ({ id: "p1", cls: "send-pay", tool: "send_email", reason: "outside-mandate", at: now - 60_000, expiresAt: now + 3_600_000, mine });
let activity: { events: unknown[]; pendings: unknown[] };
let counts: Record<string, { waiting: number; mine: number }>;
let responsible: { name: string; you: boolean };
let answered: ((value: unknown) => void) | null;
let refusal: string | null;

beforeEach(() => {
  activity = { events: [{ at: now - 1_000, type: "mandate-refused", subject: { kind: "webhook", id: "h1" }, cls: "delete", tool: "remove_row", reason: "outside-mandate", needsAttention: true, count: 3 }], pendings: [] };
  counts = {};
  responsible = { name: "Ana", you: true };
  answered = null;
  refusal = null;
  fixture.dispatch.mockReset();
  fixture.api.mockReset();
  fixture.api.mockImplementation(async (url, init) => {
    const path = url as string, method = (init as RequestInit | undefined)?.method ?? "GET";
    if (path === "/api/automations/activity") return { automations: counts };
    if (path.endsWith("/activity")) return activity;
    if (path.endsWith("/mandate")) return { mandate: null, responsible, able: {} };
    if (method === "POST" && path.includes("/pendings/") && refusal) throw new Error(refusal);
    if (method === "POST" && path.includes("/pendings/")) return new Promise((resolve) => { answered = resolve; });
    return {};
  });
  fixture.state = { hydrated: true, bots: [bot], selectedId: "", routines: [], webhooks: [hook("h1", "Daily totals")], routineRuns: [], webhookAttempts: [], routinesLoadState: "ready", webhookIngress: { available: true, baseUrl: "http://127.0.0.1:8800" } };
  vi.stubGlobal("confirm", vi.fn(() => true));
});
afterEach(() => { root?.unmount(); root = null; document.body.innerHTML = ""; vi.unstubAllGlobals(); });

const panel = async (extra: Record<string, unknown> = {}) => {
  const automation = automationsFrom({ routines: [], webhooks: [hook("h1", "Daily totals", extra)] as never, runs: [], bots: [bot] })[0]!;
  mount(createElement(AutomationPanel, { automation, sentence: "When another app sends", onClose: vi.fn(), onEdit: vi.fn(), onDeleted: vi.fn() }));
  await settle();
  await settle();
};

describe("the follow-up in the panel", () => {
  it("shows that its words wait for its author, only while they do", async () => {
    await panel();
    expect(container.querySelector("[data-automation-unconfirmed]")).toBeNull();
    root?.unmount();
    await panel({ unconfirmed: true });
    expect(container.querySelector("[data-automation-unconfirmed]")).not.toBeNull();
  });

  it("says who answers for it and what was refused, how many times", async () => {
    await panel();
    expect(container.textContent).toContain("Responsible: you");
    expect(container.textContent).toContain("Delete");
    expect(container.textContent).toContain("remove_row");
    expect(container.textContent).toContain("×3");
  });

  it("names where an event's content came from", async () => {
    activity.events = [{ at: now, type: "outside-content-read", subject: { kind: "webhook", id: "h1" }, source: "mcp:crm", needsAttention: true, count: 1 }];
    await panel();
    expect(container.textContent).toContain("crm");
    expect(container.textContent).not.toContain("mcp:");
  });

  it("offers yes and no only to the responsible", async () => {
    responsible = { name: "Ana", you: false };
    activity.pendings = [waiting(false)];
    await panel();
    expect(container.textContent).toContain("Responsible: Ana");
    expect(container.textContent).toContain("Waiting for Ana");
    expect(buttons("Allow")).toHaveLength(0);
    expect(buttons("Refuse")).toHaveLength(0);
  });

  it("answers once, and reads the follow-up again", async () => {
    activity.pendings = [waiting(true)];
    await panel();
    flushSync(() => button("Allow").click());
    flushSync(() => button("Allow").click());
    expect(calls("POST", "/api/automations/h1/pendings/p1")).toHaveLength(1);
    expect((calls("POST", "/api/automations/h1/pendings/p1")[0]![1] as RequestInit).body).toBe(JSON.stringify({ allow: true }));
    activity.pendings = [];
    answered!({ ok: true });
    await vi.waitFor(() => expect(buttons("Allow")).toHaveLength(0));
  });

  it("shows the server's refusal when the answer is no longer theirs", async () => {
    activity.pendings = [waiting(true)];
    await panel();
    refusal = "Only the person responsible for this automation answers this.";
    flushSync(() => button("Refuse").click());
    await vi.waitFor(() => expect(container.textContent).toContain("Only the person responsible"));
  });

  it("says why one is paused for want of authority, and takes it over only after a yes", async () => {
    responsible = { name: "Ana", you: false };
    await panel({ enabled: false, pausedReason: "author-inactive" });
    expect(container.textContent).toContain("is no longer active");
    vi.stubGlobal("confirm", vi.fn(() => false));
    flushSync(() => button("Reactivate and take over").click());
    expect(calls("POST", "/api/webhooks/h1/take")).toHaveLength(0);
    vi.stubGlobal("confirm", vi.fn(() => true));
    flushSync(() => button("Reactivate and take over").click());
    await settle();
    expect(calls("POST", "/api/webhooks/h1/take")).toHaveLength(1);
  });

  it("offers no take-over on one's own paused automation", async () => {
    await panel({ enabled: false, pausedReason: "author-lacks-permission" });
    expect(container.textContent).toContain("no longer has the permission");
    expect(buttons("Reactivate and take over")).toHaveLength(0);
  });
});

describe("the list", () => {
  const page = async () => {
    fixture.state = { ...fixture.state, webhooks: [hook("h1", "Daily totals"), hook("h2", "Weekly report"), hook("h3", "Stock check")] };
    counts = { h1: { waiting: 1, mine: 1 }, h2: { waiting: 2, mine: 0 } };
    mount(createElement(TriggersPage, { onBack: vi.fn(), onOpenRoom: vi.fn() }));
    await settle();
    await settle();
  };
  const shown = () => [...container.querySelectorAll("[data-automation]")].map((one) => one.getAttribute("data-automation"));

  it("marks what waits for this person", async () => {
    await page();
    const row = container.querySelector('[data-automation="h1"]')!;
    expect(row.textContent).toContain("1 waiting for you");
    expect(container.querySelector('[data-automation="h2"]')!.textContent).not.toContain("waiting for you");
  });

  it("filters to what waits for this person, not for someone else", async () => {
    await page();
    flushSync(() => button("Needs me (1)").click());
    expect(shown()).toEqual(["h1"]);
    flushSync(() => button("Needs me (1)").click());
    expect(shown()).toHaveLength(3);
  });

  it("offers no filter when nothing waits", async () => {
    mount(createElement(TriggersPage, { onBack: vi.fn(), onOpenRoom: vi.fn() }));
    await settle();
    expect(container.textContent).not.toContain("Needs me");
  });
});

describe("an automation seen only in summary", () => {
  const summary = (extra: Record<string, unknown> = {}) => hook("h1", "Daily totals", { prompt: undefined, endpointId: undefined, contentHidden: true, authorName: "Ana", ...extra });
  const summaryPanel = async (extra: Record<string, unknown> = {}) => {
    responsible = { name: "Ana", you: false };
    const automation = automationsFrom({ routines: [], webhooks: [summary(extra)] as never, runs: [], bots: [bot] })[0]!;
    mount(createElement(AutomationPanel, { automation, sentence: "When another app sends something, Scout", onClose: vi.fn(), onEdit: vi.fn(), onDeleted: vi.fn() }));
    await settle();
    await settle();
  };
  const list = async (extra: Record<string, unknown> = {}) => {
    fixture.state = { ...fixture.state, webhooks: [summary(extra)] };
    mount(createElement(TriggersPage, { onBack: vi.fn(), onOpenRoom: vi.fn() }));
    await settle();
  };

  it("says whose the instructions are in the list, and nothing of what they ask", async () => {
    await list();
    expect(container.textContent).toContain("The instructions are Ana's.");
    expect(container.textContent).not.toContain("does the work");
  });

  it("does not say it never ran: another's runs are only kept from them", async () => {
    await list();
    expect(container.textContent).not.toContain("hasn't run yet");
    root!.unmount(); document.body.innerHTML = "";
    await summaryPanel();
    expect(container.textContent).not.toContain("It hasn't run yet.");
    expect(container.textContent).not.toContain("Recent runs");
  });

  it("names no one when the author has no name", async () => {
    await list({ authorName: undefined });
    expect(container.textContent).toContain("The instructions are another person's.");
  });

  it("has no editor and no address, and takes over only after a yes that says the effect", async () => {
    await summaryPanel();
    expect(container.textContent).toContain("The instructions are Ana's.");
    expect(buttons("Edit")).toHaveLength(0);
    expect(buttons("Copy address")).toHaveLength(0);
    expect(buttons("Pause")).toHaveLength(1);
    expect(buttons("Delete")).toHaveLength(1);
    const confirm = vi.fn(() => false);
    vi.stubGlobal("confirm", confirm);
    flushSync(() => button("Take over").click());
    expect(confirm).toHaveBeenCalledWith(expect.stringMatching(/become its author.*see its instructions/));
    expect(calls("POST", "/api/webhooks/h1/take")).toHaveLength(0);
    vi.stubGlobal("confirm", vi.fn(() => true));
    flushSync(() => button("Take over").click());
    await settle();
    expect(calls("POST", "/api/webhooks/h1/take")).toHaveLength(1);
  });

  it("offers one take-over, not two, when paused for want of authority", async () => {
    await summaryPanel({ enabled: false, pausedReason: "author-inactive" });
    expect(buttons("Reactivate and take over")).toHaveLength(1);
    expect(buttons("Take over")).toHaveLength(0);
  });

  it("has no switch or Resume while paused for want of authority: turning it on would take it over unasked", async () => {
    await summaryPanel({ enabled: false, pausedReason: "author-inactive" });
    expect(buttons("Resume")).toHaveLength(0);
    root!.unmount(); document.body.innerHTML = "";
    await list({ enabled: false, pausedReason: "author-inactive" });
    expect(container.querySelector('[data-automation="h1"] [role="switch"]')).toBeNull();
  });

  // Q897: it would run with the author's authority. Whoever only sees the summary takes it over first.
  it("offers no Run now to who only sees the summary, whatever its state", async () => {
    await summaryPanel();
    expect(buttons("Run now")).toHaveLength(0);
    expect(buttons("Take over")).toHaveLength(1);
    root!.unmount(); document.body.innerHTML = "";
    await summaryPanel({ enabled: false, pausedReason: "awaiting-author" });
    expect(buttons("Run now")).toHaveLength(0);
  });

  it("can't be turned on by another while it waits for its author, only taken over", async () => {
    await summaryPanel({ enabled: false, pausedReason: "awaiting-author" });
    expect(container.textContent).toContain("Waiting for its author");
    expect(buttons("Resume")).toHaveLength(0);
    expect(buttons("Turn on")).toHaveLength(0);
    expect(buttons("Take over")).toHaveLength(1);
    root!.unmount(); document.body.innerHTML = "";
    await list({ enabled: false, pausedReason: "awaiting-author" });
    expect(container.querySelector('[data-automation="h1"] [role="switch"]')).toBeNull();
    expect(container.textContent).toContain("Waiting for its author");
  });

  it("gives the author of one that waits the button that turns it on", async () => {
    const automation = automationsFrom({ routines: [], webhooks: [hook("h1", "Daily totals", { enabled: false, pausedReason: "awaiting-author" })] as never, runs: [], bots: [bot] })[0]!;
    mount(createElement(AutomationPanel, { automation, sentence: "s", onClose: vi.fn(), onEdit: vi.fn(), onDeleted: vi.fn() }));
    await settle();
    expect(buttons("Turn on")).toHaveLength(1);
    expect(buttons("Run now")).toHaveLength(1);
    expect(container.textContent).toContain("Waiting for its author");
  });
});

describe("the follow-up of one seen only in summary", () => {
  it("says how many wait and were refused, and nothing of what", async () => {
    responsible = { name: "Ana", you: false };
    activity = { summary: true, waiting: 2, refused: 5, events: [], pendings: [] } as never;
    await panel({ prompt: undefined, contentHidden: true, authorName: "Ana" });
    expect(container.textContent).toContain("Waiting for an answer: 2");
    expect(container.textContent).toContain("Refused: 5");
    expect(container.querySelector("[data-follow-up-event]")).toBeNull();
    expect(buttons("Allow")).toHaveLength(0);
  });
});

describe("results their author's lists don't show", () => {
  it("stand where the runs would, with each state and answer", async () => {
    activity = { events: [], pendings: [], runs: [{ id: "run-1", at: now - 1_000, status: "completed", answer: "Totals are 42." }, { id: "run-2", at: now - 2_000, status: "failed" }] } as never;
    await panel();
    expect(container.textContent).toContain("Totals are 42.");
    expect(container.querySelectorAll("[data-run-result]")).toHaveLength(2);
    expect(container.textContent).not.toContain("It hasn't run yet.");
  });
});
