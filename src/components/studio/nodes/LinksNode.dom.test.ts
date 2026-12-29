// @vitest-environment happy-dom
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";
import { CONFIG_MATRIX, PROFILES } from "@/testing/bot-config-matrix";
import type { LinkView, LinkWebAction, OutsideEntry } from "../../../../shared/agent-link-view";
import type { StudioView } from "../../../../shared/studio";
import { createStudioConfig, OpenNodeContext } from "../open/studio-config";

const fixture = vi.hoisted(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  return { state: {} as Record<string, unknown>, manages: true, dispatch: vi.fn<(action: Record<string, unknown>) => void>() };
});
vi.mock("@/state/store-select", async (original) => ({ ...await original<typeof import("@/state/store-select")>(), useStoreDispatch: () => fixture.dispatch, useStoreSelector: (pick: (from: unknown) => unknown) => pick(fixture.state) }));
vi.mock("@/identity/use-identity", () => ({ useIdentity: () => ({ status: "server" }) }));
vi.mock("@/lib/default-bot", async (original) => ({ ...await original<typeof import("@/lib/default-bot")>(), useViewerEmail: () => "lia@example.test", someoneElsesDefaultBot: () => false }));
vi.mock("@/lib/org-events", () => ({ useOrgChanges: () => {} }));
vi.mock("../card/card-hold", () => ({ useCardWho: () => ({ manages: fixture.manages }) }));
import { LinksNode } from "./LinksNode";

const link = (id: string, actions: LinkWebAction[] = [], more: Partial<LinkView> = {}): LinkView => ({
  id, side: "mine", from: { kind: "bot", name: `Asker ${id}`, botId: `x${id}`, mine: false }, to: { kind: "bot", name: "Cotações", botId: "led", mine: true },
  can: ["ask"], reads: [], rounds: 3, expiresAt: null, standing: { status: "active" }, actions, ...more,
} as LinkView);
const PAUSED = { standing: { status: "paused", reason: "paused" } } as Partial<LinkView>;
const VIEW = { version: "1", root: "company", places: [], links: [], unavailable: [], items: [], nodes: [{ id: "bot:led", kind: "bot", name: "Cotações", can: [] }] } as unknown as StudioView;

let host: HTMLDivElement, root: Root, links: LinkView[], outside: OutsideEntry[], calls: { method: string; path: string; body?: unknown }[], down: Set<string>;
const settle = () => act(async () => { for (let turn = 0; turn < 60; turn += 1) await Promise.resolve(); await new Promise((go) => setTimeout(go, 0)); });
const draw = async () => {
  await act(async () => root.render(h(OpenNodeContext.Provider, { value: { slot: null, side: undefined, config: createStudioConfig(), bring: () => {} } }, h(LinksNode, { bot: "bot:led", view: VIEW, hold: () => () => {}, reload: () => {} }))));
  await settle();
};
const row = (id: string) => host.querySelector<HTMLElement>(`[data-studio-row="${id}"]`);
const toggle = (id: string) => row(id)!.querySelector<HTMLButtonElement>("[role=switch]");
const named = (name: string, where: ParentNode = document) => [...where.querySelectorAll<HTMLButtonElement>("button")].find((one) => !one.closest("[hidden]") && (one.getAttribute("aria-label") ?? one.textContent) === name);
const press = async (what: HTMLElement | null | undefined) => { await act(async () => what!.click()); await settle(); };
const open = (id: string) => press(named(`Asker ${id} → Cotações`, row(id)!));
const modal = () => document.querySelector<HTMLElement>("[data-studio-modal]");
const shown = () => [...modal()!.querySelectorAll<HTMLElement>("button")].filter((one) => !one.closest("[hidden]")).map((one) => one.getAttribute("aria-label") ?? one.textContent);
const wrote = () => calls.filter(({ method }) => method !== "GET").map(({ path, body }) => [path, ...(body ? [body] : [])]);

beforeEach(() => {
  setLocale("en");
  fixture.manages = true; fixture.dispatch.mockReset();
  fixture.state = { bots: [{ id: "led", name: "Cotações", threadId: "t1", tasks: [], messages: [] }] };
  links = []; outside = []; calls = []; down = new Set();
  vi.stubGlobal("fetch", vi.fn(async (path: string, init?: RequestInit) => {
    const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
    const method = init?.method ?? "GET", body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ method, path, body });
    if (down.has(path)) return reply({ error: "no" }, 500);
    if (path === "/api/agent-links" && method === "GET") return reply({ links, outside });
    if (path.endsWith("/exchange")) return reply({ entries: [{ at: 1, request: "What is due?", answer: "Two bills." }] });
    if (path.endsWith("/requests")) return reply({ requests: [{ at: 1, from: "Asker", state: "answered", sent: 1 }] });
    if (path.startsWith("/api/agent-links/askers/")) return reply({ groups: [], bots: [{ id: "b9", name: "Estoque" }], people: [] });
    const [, id, action] = /^\/api\/agent-links\/([^/]+)\/(\w+)$/.exec(path) ?? [];
    if (action === "pause") links = links.map((one) => one.id === id ? link(id, ["resume", "end"], PAUSED) : one);
    if (action === "resume" || action === "accept") links = links.map((one) => one.id === id ? link(id, ["pause", "end"]) : one);
    if (action === "end") links = links.filter((one) => one.id !== id);
    return reply({});
  }));
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); document.body.replaceChildren(); vi.unstubAllGlobals(); });

describe("the list", () => {
  it("tells each link of this bot with its state in words, and nothing of another's", async () => {
    links = [link("a"), link("b", [], PAUSED), link("c", [], { standing: { status: "pending", reason: "awaiting-admin" } as never }), link("z", [], { to: { kind: "bot", name: "Two", botId: "b2", mine: true } })];
    await draw();
    expect([...host.querySelectorAll("[data-studio-row]")].map((one) => one.getAttribute("data-studio-row"))).toEqual(["a", "b", "c"]);
    expect(row("a")!.textContent).toContain("Active");
    expect(row("a")!.textContent).toContain("May ask");
    expect(row("b")!.textContent).toContain("Paused");
    expect(row("c")!.textContent).toContain("Waiting for an admin");
  });

  it("does not tell a reading that failed as none, and reads again", async () => {
    down.add("/api/agent-links");
    await draw();
    expect(host.querySelector("[role=alert]")!.textContent).toContain("Couldn't load the links.");
    expect(host.textContent).not.toContain("no links");
    down.clear();
    await press(named("Try again", host));
    expect(host.textContent).toContain("This bot has no links yet");
  });

  it("only shows what enters from outside", async () => {
    outside = [{ kind: "agent", botId: "led", bot: "Cotações", name: "ERP", responsible: "Ana", stopped: true }, { kind: "api", botId: "b2", bot: "Two" }];
    await draw();
    const part = host.querySelector<HTMLElement>("[data-studio-outside]")!;
    expect(part.textContent).toContain("ERP");
    expect(part.textContent).toContain("Ana");
    expect(part.textContent).toContain("Stopped");
    expect(part.textContent).not.toContain("Two");
    expect(part.querySelectorAll("button, input, [role=switch]").length).toBe(0);
  });
});

describe("what may be done to one", () => {
  it("offers only what the server sent", async () => {
    links = [link("a"), link("b", ["pause"]), link("c", ["accept"]), link("d", ["approve", "limit", "end"])];
    await draw();
    expect(["a", "b", "c", "d"].map((id) => toggle(id) !== null)).toEqual([false, true, false, false]);
    expect(named("Accept", row("c")!)).toBeDefined();
    expect(named("Approve", row("c")!)).toBeUndefined();
    expect(named("Approve", row("d")!)).toBeDefined();
    await open("a");
    expect(shown()).toEqual(["Close"]);
    await press(named("Close", modal()!));
    await open("d");
    expect(shown()).toEqual(["Close", "Change limits", "Undo"]);
  });

  it("pauses at once, with an undo, and shows what comes back before resuming", async () => {
    links = [link("a", ["pause", "end"])];
    await draw();
    await press(toggle("a"));
    expect(wrote()).toEqual([["/api/agent-links/a/pause"]]);
    expect(toggle("a")!.getAttribute("aria-checked")).toBe("false");
    await press(named("Undo", row("a")!));
    expect(wrote()[1]).toEqual(["/api/agent-links/a/resume"]);
    await press(toggle("a"));
    await press(toggle("a"));
    expect(wrote().length).toBe(3);
    const asked = row("a")!.querySelector<HTMLElement>("[data-studio-inline-preview]")!;
    expect(asked.textContent).toContain("May ask");
    await press(named("Apply", asked));
    expect(wrote()[3]).toEqual(["/api/agent-links/a/resume"]);
  });

  it("shows what a link lets before accepting it", async () => {
    links = [link("a", ["accept"], { standing: { status: "pending", reason: "awaiting-grant" } as never })];
    await draw();
    await press(named("Accept", row("a")!));
    expect(wrote()).toEqual([]);
    await press(named("Apply", row("a")!));
    expect(wrote()).toEqual([["/api/agent-links/a/accept"]]);
  });

  it("says it on the link when the server refused", async () => {
    links = [link("a", ["pause"])];
    down.add("/api/agent-links/a/pause");
    await draw();
    await press(toggle("a"));
    expect(row("a")!.querySelector("[role=alert]")!.textContent).toContain("Couldn't do that");
    expect(toggle("a")!.getAttribute("aria-checked")).toBe("true");
  });
});

describe("the window of a link", () => {
  it("is one, and each thing in it is a step that goes back", async () => {
    links = [link("a", ["limit", "end"], { files: ["prazos.pdf"], exchange: true, history: true })];
    await draw();
    await open("a");
    for (const [step, text] of [["Requests and answers", "Two bills."], ["History", "Answered"], ["Files", "prazos.pdf"]] as const) {
      await press(named(step, modal()!));
      expect(document.querySelectorAll("[role=dialog]").length).toBe(1);
      expect(modal()!.querySelector("h2")!.textContent).toBe(step);
      expect(modal()!.textContent).toContain(text);
      await press(named("Back", modal()!));
      expect(modal()!.querySelector("h2")!.textContent).toBe("Asker a → Cotações");
    }
  });

  it("changes the limits, and goes back to the link", async () => {
    links = [link("a", ["limit"])];
    await draw();
    await open("a");
    await press(named("Change limits", modal()!));
    await press([...modal()!.querySelectorAll("label")].find((one) => one.textContent === "notify")!.querySelector("input"));
    await press(named("Save", modal()!));
    expect(wrote()).toEqual([["/api/agent-links/a/limit", { can: ["ask", "notify"] }]]);
    expect(modal()!.querySelector("h2")!.textContent).toBe("Asker a → Cotações");
  });

  it("keeps what was typed in the limits, and says so, when they were refused", async () => {
    links = [link("a", ["limit"])];
    down.add("/api/agent-links/a/limit");
    await draw();
    await open("a");
    await press(named("Change limits", modal()!));
    const box = () => [...modal()!.querySelectorAll("label")].find((one) => one.textContent === "notify")!.querySelector("input")!;
    await press(box());
    await press(named("Save", modal()!));
    expect(modal()!.querySelector("h2")!.textContent).toBe("Change limits");
    expect(modal()!.querySelector("[role=alert]")!.textContent).toContain("Couldn't do that");
    expect(box().checked).toBe(true);
  });

  it("stops releasing a file", async () => {
    links = [link("a", [], { files: ["prazos.pdf", "notas.pdf"], history: true })];
    await draw();
    await open("a");
    await press(named("Files", modal()!));
    await press(named("Stop releasing notas.pdf", modal()!));
    expect(wrote()).toEqual([["/api/agent-links/a/limit", { dropFile: { at: 1, name: "notas.pdf" } }]]);
  });

  it("asks before undoing the link, and closes once it is gone", async () => {
    links = [link("a", ["end"])];
    await draw();
    await open("a");
    await press(named("Undo", modal()!));
    expect(wrote()).toEqual([]);
    expect(modal()!.textContent).toContain("This cannot be undone");
    await press(named("Undo link", modal()!));
    expect(wrote()).toEqual([["/api/agent-links/a/end"]]);
    expect(modal()).toBeNull();
    expect(row("a")).toBeNull();
  });

  it("goes to the conversation that answers it, only when the server says which", async () => {
    links = [link("a", [], { conversation: { botId: "led", threadId: "t9" } })];
    await draw();
    await open("a");
    await press(named("Open conversation", modal()!));
    expect(fixture.dispatch.mock.calls.map(([action]) => action.type)).toEqual(["select", "switchTask", "revealThread"]);
    expect(modal()).toBeNull();
  });
});

describe("who may ask this bot", () => {
  it("lets one more ask, from its own window", async () => {
    await draw();
    await press(named("Add", host));
    expect(modal()!.textContent!.split("Who may ask this agent").length).toBe(2);
    expect(calls.some(({ path }) => path === "/api/agent-links/askers/led")).toBe(true);
    expect(modal()!.querySelector("[data-link-askers]")).not.toBeNull();
  });

  it("says when who may be chosen could not be read, and asks again", async () => {
    down.add("/api/agent-links/askers/led");
    await draw();
    await press(named("Add", host));
    expect(modal()!.querySelector("[role=alert]")).not.toBeNull();
    down.clear();
    await press(named("Try again", modal()!));
    expect(modal()!.querySelector("[role=alert]")).toBeNull();
    expect(modal()!.querySelector("[data-link-askers]")).not.toBeNull();
  });

  it("is not offered to who does not manage it, nor on a person's own agent", async () => {
    fixture.manages = false;
    await draw();
    expect(named("Add", host)).toBeUndefined();
    fixture.manages = true;
    fixture.state = { bots: [{ id: "led", name: "Cotações", defaultBot: true, tasks: [], messages: [] }] };
    await draw();
    expect(named("Add", host)).toBeUndefined();
    expect(calls.some(({ path }) => path.includes("askers"))).toBe(false);
  });
});

describe("the rows of the matrix", () => {
  const rows = CONFIG_MATRIX.filter(({ id }) => id.startsWith("links."));
  it("has a case for each", () => expect(rows.map(({ id }) => id)).toEqual(["links.list", "links.terms", "links.askers", "links.outside"]));

  it.each(PROFILES)("draws for %s what the server sends them, and no more", async (who) => {
    const sees = (id: string) => rows.find((one) => one.id === id)!.sees!.includes(who), changes = (id: string) => rows.find((one) => one.id === id)!.changes!.includes(who);
    fixture.manages = changes("links.askers");
    links = sees("links.list") ? [link("a", [...(changes("links.list") ? ["pause" as const] : []), ...(changes("links.terms") ? ["limit" as const] : [])], sees("links.terms") ? { history: true } : {})] : [];
    outside = sees("links.outside") ? [{ kind: "api", botId: "led", bot: "Cotações" }] : [];
    await draw();
    expect(row("a") !== null).toBe(sees("links.list"));
    expect(host.querySelector("[data-studio-outside]") !== null).toBe(sees("links.outside"));
    expect(named("Add", host) !== undefined).toBe(changes("links.askers"));
    if (!row("a")) return;
    expect(toggle("a") !== null).toBe(changes("links.list"));
    await open("a");
    expect(named("Change limits", modal()!) !== undefined).toBe(changes("links.terms"));
    expect(named("History", modal()!) !== undefined).toBe(sees("links.terms"));
  });
});
