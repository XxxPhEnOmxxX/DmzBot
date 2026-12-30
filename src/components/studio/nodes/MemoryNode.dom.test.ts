// @vitest-environment happy-dom
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { StudioView } from "../../../../shared/studio";
import { setLocale } from "@/lib/i18n";
import { initialState, StoreContext, type AppState, type Bot } from "@/state/store";
import { setTeamPeople } from "@/state/team-people";
import { CONFIG_MATRIX, PROFILES, type Profile } from "@/testing/bot-config-matrix";
import { createStudioConfig, draftField, OpenNodeContext, type StudioConfig } from "../open/studio-config";

const may = vi.hoisted(() => { (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true; return { holds: new Set<string>(), advanced: true }; });
vi.mock("@/lib/use-permission", async (original) => ({ ...await original<object>(), useCan: (...all: string[]) => all.every((one) => may.holds.has(one)), useServerGrants: (one: string) => may.holds.has(one) }));
vi.mock("@/lib/interface-mode", async (original) => ({ ...await original<object>(), useAdvancedMode: () => may.advanced }));
import { MemoryNode } from "./MemoryNode";

const ME = "p_aaaaaaaaaaaaaaaaaaaaaa", OTHER = "p_bbbbbbbbbbbbbbbbbbbbbb", NODE = "bot:led";
const SETS_UP: readonly Profile[] = ["owner", "manager", "responsible", "personal-owner"];
const LEVEL: Partial<Record<Profile, "chat" | "view">> = { chatter: "chat", viewer: "view", connectors: "view", operator: "view" };

let hidden = false, host: HTMLDivElement, slot: HTMLDivElement, root: Root, config: StudioConfig, state: AppState, profile: Profile, bot: Bot, chatOpen: boolean;
let mine: Record<string, string>, files: Record<string, string>, thread: { text: string; scoped: boolean }, rooms: boolean, modelSteps: boolean, heavy: boolean, over: boolean, journal: object[], lending: object | undefined, refuse: Record<string, [number, object]>, slow: Promise<void> | null, late: Promise<void> | null;
let calls: { method: string; path: string; body?: any }[], denied: string[], held: number, reload: ReturnType<typeof vi.fn<() => void>>;

const hash = (text: string) => `h(${text})`;
const settle = () => act(async () => { for (let turn = 0; turn < 60; turn += 1) await Promise.resolve(); await new Promise((go) => setTimeout(go, 0)); for (let turn = 0; turn < 60; turn += 1) await Promise.resolve(); });
const draw = async (over: Partial<Bot> = {}) => {
  bot = { ...bot, ...over };
  state = { ...state, bots: [bot], config: { ...state.config, features: { roomMemoryCapture: rooms } } } as AppState;
  const view = { version: "1", root: "company", places: [], links: [], unavailable: [], items: [], nodes: [{ id: NODE, kind: "bot", name: "Ledger", can: [], ...(hidden && { items: "withheld" }) }] } as StudioView;
  const store = { state, dispatch: (action: { type: string; config?: { features?: object } }) => { if (action.type === "configStatus") state = { ...state, config: { ...state.config, ...action.config } } as AppState; }, flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} };
  await act(async () => root.render(h(StoreContext.Provider, { value: store as never }, h(OpenNodeContext.Provider, { value: { slot, side: undefined, config, bring: () => {} } },
    h(MemoryNode, { bot: NODE, view, hold: () => { held += 1; return () => { held -= 1; }; }, reload, chatOpen })))));
  await settle();
};
const as = async (who: Profile, holds: readonly string[] = ["server.manage", "providers.manage"]) => {
  profile = who;
  may.holds = new Set([...holds, ...(who === "manager" ? ["bots.manage"] : [])]);
  bot = {
    id: "led", threadId: "t1", name: "Ledger", messages: [], tasks: [{ threadId: "t1", title: "Main", createdAt: 1 }], modelSelection: { instanceId: "claude", model: "opus" },
    yourAccess: LEVEL[who] ?? "edit", createdBy: who === "owner" ? ME : OTHER, ...(who === "personal-owner" && { defaultBot: { person: ME } }), ...(who === "responsible" && { yourManage: true }), ...(who === "manager" && { settingsOnly: true }),
  } as unknown as Bot;
  await draw();
};
const $ = <E extends HTMLElement = HTMLElement>(selector: string, where: ParentNode = document) => where.querySelector<E>(selector);
const part = (name: string) => $(`[data-memory-part="${name}"]`);
const file = (path: string) => $(`[data-memory-file="${path}"]`);
const button = (name: string, where: ParentNode = document) => [...where.querySelectorAll<HTMLButtonElement>("button")].find((one) => (one.getAttribute("aria-label") ?? one.textContent) === name);
const press = async (element: HTMLElement | null | undefined) => { await act(async () => element!.click()); await settle(); };
const type = (element: HTMLInputElement | HTMLTextAreaElement, text: string) => act(async () => {
  Object.getOwnPropertyDescriptor(element instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype, "value")!.set!.call(element, text);
  element.dispatchEvent(new Event("input", { bubbles: true }));
});
const toggle = (name: string) => $<HTMLButtonElement>("[role=switch]", part(name)!);
const card = () => $("[data-studio-reading]", slot), modal = () => $("[data-studio-modal]"), area = () => $<HTMLTextAreaElement>("textarea", modal()!)!;
const open = async (path: string) => press($("button", file(path)!));
const edit = async (path: string) => { await open(path); await press(button("Edit", card()!)); };
const choose = async (path: string, label: string) => { await press($("[aria-haspopup=menu]", file(path)!)); await press([...document.querySelectorAll<HTMLElement>("[role=menuitem]")].find((one) => one.textContent === label)); };
const wrote = () => calls.filter(({ method }) => method !== "GET").map(({ method, path, body }) => [method, path, ...(body ? [body] : [])]);

beforeEach(() => {
  setLocale("en");
  may.advanced = true;
  hidden = false;
  config = createStudioConfig(); chatOpen = true; modelSteps = true; rooms = false; heavy = false; over = false; lending = undefined; refuse = {}; slow = null; late = null; calls = []; denied = []; held = 0; reload = vi.fn<() => void>();
  files = { "MEMORY.md": "Pay on Fridays.", "memory/prazos.md": "Five days.", "memory/log/2026-12-27.md": "Checked three invoices." };
  thread = { text: "Waits for the quote.", scoped: true };
  mine = { "MEMORY.md": "Call me Lia.", "memory/reports.md": "Short ones." };
  journal = [{ id: "j1", at: 1, botId: "led", path: "memory/prazos.md", actor: "bot", via: "turn", kind: "edited", beforeHash: "a", afterHash: "b", diff: "+Five days.", added: 1, removed: 0, canRevert: true }];
  state = { ...initialState, instances: [{ instanceId: "claude", driverKind: "claudeAgent", displayName: "Claude", snapshot: { state: "available" }, capabilities: {}, models: { default: "opus", options: [{ id: "haiku", label: "Haiku" }] } }], config: {} } as unknown as AppState;
  setTeamPeople({ people: [], me: { key: ME, email: "", name: "Lia", role: "member" } as never, admin: false, needsYou: [], perPerson: true });
  vi.stubGlobal("confirm", vi.fn(() => true));
  vi.stubGlobal("fetch", vi.fn(async (path: string, init?: RequestInit) => {
    const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
    const method = init?.method ?? "GET", body = init?.body ? JSON.parse(String(init.body)) : undefined, url = new URL(path, "http://x"), rest = url.pathname.replace("/api/bots/led", ""), at = url.searchParams.get("path") ?? "MEMORY.md";
    calls.push({ method, path, ...(body && { body }) });
    const no = refuse[`${method} ${url.pathname}`];
    if (no) return reply(no[1], no[0]);
    const overview = () => {
      const listed = (log: boolean) => Object.keys(files).filter((one) => one !== "MEMORY.md" && one.startsWith("memory/log/") === log).map((one) => ({ path: one, name: one.split("/").at(-1), bytes: files[one]!.length, modifiedAt: 1 }));
      return { botId: "led", workspacePath: "/data/bots/led", index: { lines: over ? 260 : 40, bytes: 2_000, maxLines: 200, maxBytes: 24_000, loadedLines: over ? 200 : 40, loadedBytes: 2_000, truncated: over, hash: "h" }, topics: listed(false), logs: listed(true), ...(lending && { lendingReview: lending }) };
    };
    const doc = (one: string) => ({ path: one, text: files[one] ?? "", hash: hash(files[one] ?? ""), exists: one in files });
    if (rest.startsWith("/memory/mine")) {
      const own = (one: string) => ({ path: one, text: mine[one] ?? "", hash: hash(mine[one] ?? ""), exists: one in mine });
      const overview = () => ({ topics: Object.keys(mine).filter((one) => one !== "MEMORY.md").map((one) => ({ path: one })) });
      if (rest === "/memory/mine") return reply(overview());
      if (rest === "/memory/mine/file") {
        if (method !== "PUT") return reply(own(at));
        mine[body.path] = body.text;
        return reply({ ...own(body.path), overview: overview() });
      }
      if (rest === "/memory/mine/journal") return reply({ entries: [{ ...journal[0], id: "o1", path: "MEMORY.md", diff: "+Call me Lia." }] });
      if (rest === "/memory/mine/upkeep") return reply({ enabled: true });
      if (rest === "/memory/mine/tidy") { mine["MEMORY.md"] = "Tidied."; return reply({ report: { expired: 0, duplicates: 1, superseded: 0, organized: 0 } }); }
      mine["MEMORY.md"] = "Before.";
      return reply(own("MEMORY.md"));
    }
    if (rest.startsWith("/memory/thread/")) {
      if (!CONFIG_MATRIX.find(({ id }) => id === "memory.thread-notes")!.sees!.includes(profile)) { denied.push(path); return reply({ error: "no" }, 404); }
      if (method === "PUT") { if (body.expectedHash !== hash(thread.text)) return reply({ error: "since", current: thread.text, currentHash: hash(thread.text) }, 409); thread.text = body.text; }
      return reply({ path: "memory/threads/t1.md", text: thread.text, hash: hash(thread.text), exists: true, scoped: thread.scoped });
    }
    if ((rest.startsWith("/memory") || rest === "/system-prompt") && !SETS_UP.includes(profile)) { denied.push(path); return reply({ error: "no" }, 403); }
    if (rest === "/memory") { const told = overview(), wait = late; late = null; await wait; return reply(told); }
    if (rest === "/memory/file" && method === "GET") return reply(doc(at));
    if (rest === "/memory/file" && method === "DELETE") { delete files[at]; return reply({ ok: true, overview: overview() }); }
    if (rest === "/memory/file") {
      await slow;
      if (body.expectedHash !== hash(files[body.path] ?? "")) return reply({ error: "since", current: files[body.path] ?? "", currentHash: hash(files[body.path] ?? "") }, 409);
      files[body.path] = body.text;
      return reply({ ok: true, ...doc(body.path), overview: overview() });
    }
    if (rest === "/memory/journal") return reply({ entries: journal });
    if (rest.endsWith("/revert")) { files["memory/prazos.md"] = "Four days."; return reply({ ok: true, ...doc("memory/prazos.md"), overview: overview() }); }
    if (rest === "/memory/upkeep") return reply({ enabled: true, modelSteps, memoryModel: { instanceId: "claude" }, lastTidy: { at: 1, expired: 2, duplicates: 0, superseded: 0, deferred: 0, contradictionsChecked: true } });
    if (rest === "/memory/tidy") return reply({ report: { at: 2, expired: 0, duplicates: 3, superseded: 0, deferred: 0, contradictionsChecked: true }, overview: overview() });
    if (rest === "/memory/reviewed") { lending = undefined; return reply({ ok: true, lendingReview: false }); }
    if (rest === "/system-prompt") return reply({ sections: [], heavy });
    if (path.startsWith("/api/bots?")) return reply({ bots: [bot] });
    if (rest === "" && method === "PATCH") { bot = { ...bot, ...body }; return reply({ bot }); }
    if (path === "/api/config") { if (method === "PATCH") rooms = body.features.roomMemoryCapture; return reply({ features: { roomMemoryCapture: rooms } }); }
    return reply({});
  }));
  host = document.body.appendChild(document.createElement("div")); slot = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); slot.remove(); setTeamPeople(null); vi.unstubAllGlobals(); });

describe("who sees and changes what", () => {
  const DRAWN: Record<string, string> = { "memory.files": "files", "memory.journal": "changes", "memory.topics": "new", "memory.capacity": "capacity", "memory.location": "path", "memory.on": "on", "memory.upkeep": "upkeep", "memory.learn-me": "about-me", "memory.learn-rooms": "rooms", "memory.model": "model", "memory.thread-notes": "thread", "memory.mine": "mine" };
  it.each(PROFILES.flatMap((who) => [[who, "advanced"], [who, "simple"]] as const))("draws for %s, in %s, the rows of the matrix, and asks for nothing it is refused", async (who, mode) => {
    may.advanced = mode === "advanced";
    await as(who);
    for (const [id, name] of Object.entries(DRAWN)) {
      const { sees, mode: only } = CONFIG_MATRIX.find((one) => one.id === id)!;
      expect(part(name) !== null, id).toBe(sees!.includes(who) && (only === undefined || only === mode));
    }
    expect(denied).toEqual([]);
    for (const [id, name] of [["memory.on", "on"], ["memory.learn-me", "about-me"], ["memory.learn-rooms", "rooms"]] as const)
      if (part(name)) expect(toggle(name) !== null, id).toBe(CONFIG_MATRIX.find((one) => one.id === id)!.changes!.includes(who));
  });

  it("says why to who may not switch it, and how it is", async () => {
    await as("viewer", []);
    expect(part("on")!.textContent).toContain("You don't manage this bot");
    expect(part("on")!.textContent).toContain("On");
    expect(part("rooms")!.textContent).toContain("Only who manages the server can do this");
  });

  it("shows the notes of the conversation only with it open beside", async () => {
    chatOpen = false;
    await as("owner");
    expect(part("thread")).toBeNull();
    expect(calls.some(({ path }) => path.includes("/thread/"))).toBe(false);
  });
});

describe("files", () => {
  it("opens one to be read, and Edit puts the window in the card's place", async () => {
    await as("owner");
    await open("memory/prazos.md");
    expect(card()!.textContent).toContain("Five days.");
    await press(button("Edit", card()!));
    expect(card()).toBeNull();
    expect(area().value).toBe("Five days.");
    await type(area(), "Six days.");
    await press(button("Save", modal()!));
    expect(wrote()).toEqual([["PUT", "/api/bots/led/memory/file", { path: "memory/prazos.md", text: "Six days.", expectedHash: hash("Five days.") }]]);
    expect(modal()).toBeNull();
    expect(config.drafts.any()).toBe(false);
    expect(file("memory/prazos.md")!.textContent).toContain("Saved");
  });

  it("keeps what was typed when the window closes, says there is a draft, and discards it", async () => {
    await as("owner");
    await edit("MEMORY.md");
    await type(area(), "Pay on Mondays.");
    await press(button("Close", modal()!));
    expect(file("MEMORY.md")!.textContent).toContain("Draft");
    await edit("MEMORY.md");
    expect(area().value).toBe("Pay on Mondays.");
    await press(button("Discard changes", modal()!));
    expect(area().value).toBe("Pay on Fridays.");
    expect(config.drafts.any()).toBe(false);
  });

  it("when the bot wrote meanwhile, overwrites it only by choice", async () => {
    await as("owner");
    await edit("memory/prazos.md");
    await type(area(), "Mine.");
    files["memory/prazos.md"] = "The bot's.";
    await press(button("Save", modal()!));
    expect(files["memory/prazos.md"]).toBe("The bot's.");
    expect(modal()!.textContent).toContain("Ledger changed this file while you were editing.");
    expect(area().value).toBe("Mine.");
    expect(button("Save", modal()!)!.disabled).toBe(true);
    await press(button("Overwrite with mine", modal()!));
    expect(files["memory/prazos.md"]).toBe("Mine.");
    expect(config.drafts.any()).toBe(false);
  });

  it("reloads the bot's version and keeps the person's text, even after closing", async () => {
    await as("owner");
    await edit("memory/prazos.md");
    await type(area(), "Mine.");
    files["memory/prazos.md"] = "The bot's.";
    await press(button("Save", modal()!));
    await press(button("Reload", modal()!));
    expect(area().value).toBe("The bot's.");
    expect($("pre", modal()!)!.textContent).toBe("Mine.");
    await press(button("Close", modal()!));
    expect(file("memory/prazos.md")!.textContent).toContain("Draft");
    await edit("memory/prazos.md");
    expect($("pre", modal()!)!.textContent).toBe("Mine.");
    await press(button("Dismiss draft", modal()!));
    expect(config.drafts.any()).toBe(false);
  });

  it("keeps both texts when it is reloaded twice", async () => {
    await as("owner");
    await edit("memory/prazos.md");
    for (const [mine, theirs] of [["One.", "Bot one."], ["Two.", "Bot two."]] as const) {
      await type(area(), mine);
      files["memory/prazos.md"] = theirs;
      await press(button("Save", modal()!));
      await press(button("Reload", modal()!));
    }
    expect($("pre", modal()!)!.textContent).toBe("One.\n\nTwo.");
  });

  it("goes on with what is typed in a window opened again before the save was answered", async () => {
    await as("owner");
    await edit("memory/prazos.md");
    await type(area(), "Six days.");
    let answer = () => {};
    slow = new Promise<void>((go) => { answer = go; });
    await press(button("Save", modal()!));
    await press(button("Close", modal()!));
    await edit("memory/prazos.md");
    await type(area(), "Six days, and more.");
    answer();
    await settle();
    expect(files["memory/prazos.md"]).toBe("Six days.");
    expect(area().value).toBe("Six days, and more.");
    expect(modal()!.textContent).not.toContain("while you were editing");
    expect(button("Save", modal()!)!.disabled).toBe(false);
  });

  it("finds the conflict of a draft from before as soon as it opens, and when a turn ends with it open", async () => {
    config.drafts.set(NODE, draftField("memory", "memory/prazos.md"), { text: "Mine.", base: hash("Older.") });
    await as("owner");
    await edit("memory/prazos.md");
    expect(modal()!.textContent).toContain("while you were editing");
    await press(button("Reload", modal()!));
    await type(area(), "Mine again.");
    expect(modal()!.textContent).not.toContain("while you were editing");
    await draw({ busy: true });
    files["memory/prazos.md"] = "The bot's.";
    await draw({ busy: false });
    expect(modal()!.textContent).toContain("while you were editing");
    expect(area().value).toBe("Mine again.");
    await type(area(), "Mine again, longer.");
    expect(modal()!.textContent).toContain("while you were editing");
    expect(button("Save", modal()!)!.disabled).toBe(true);
  });

  it("says why it was not saved and keeps the text", async () => {
    await as("owner");
    await edit("MEMORY.md");
    await type(area(), "Too long.");
    refuse["PUT /api/bots/led/memory/file"] = [413, { error: "memory files are capped" }];
    await press(button("Save", modal()!));
    expect($("[role=alert]", modal()!)!.textContent).toContain("memory files are capped");
    expect(area().value).toBe("Too long.");
  });

  it("shows a file new on the disk when the turn ends", async () => {
    await as("owner");
    await draw({ busy: true });
    files["memory/clientes.md"] = "Acme.";
    expect(file("memory/clientes.md")).toBeNull();
    await draw({ busy: false });
    expect(file("memory/clientes.md")).not.toBeNull();
    expect(reload).toHaveBeenCalled();
  });

  it("does not go back to an older list that answers late", async () => {
    await as("owner");
    let answer = () => {};
    late = new Promise<void>((go) => { answer = go; });
    await draw({ busy: true }); await draw({ busy: false });
    files["memory/clientes.md"] = "Acme.";
    await draw({ busy: true }); await draw({ busy: false });
    expect(file("memory/clientes.md")).not.toBeNull();
    answer();
    await settle();
    expect(file("memory/clientes.md")).not.toBeNull();
  });

  it("lists a text kept aside of a topic that is gone", async () => {
    config.drafts.set(NODE, draftField("memory", "kept:memory/antigo.md"), { text: "Mine." });
    await as("owner");
    await press($("button", file("memory/antigo.md")!));
    expect($("pre", modal()!)!.textContent).toBe("Mine.");
  });

  it("keeps the daily logs folded and only to be read or deleted", async () => {
    await as("owner");
    const logs = part("logs") as HTMLDetailsElement;
    expect(logs.tagName).toBe("DETAILS");
    expect(logs.open).toBe(false);
    await open("memory/log/2026-12-27.md");
    expect(card()!.textContent).toContain("Checked three invoices.");
    expect(button("Edit", card()!)).toBeUndefined();
    await choose("memory/log/2026-12-27.md", "Delete");
    expect(file("memory/log/2026-12-27.md")).toBeNull();
  });

  it("asks before deleting, and MEMORY.md is never deleted", async () => {
    await as("owner");
    vi.mocked(confirm).mockReturnValueOnce(false);
    await choose("memory/prazos.md", "Delete");
    expect(confirm).toHaveBeenCalledWith("Delete prazos.md?");
    expect(wrote()).toEqual([]);
    config.drafts.set(NODE, draftField("memory", "memory/prazos.md"), { text: "Mine." });
    await choose("memory/prazos.md", "Delete");
    expect(wrote()).toEqual([["DELETE", "/api/bots/led/memory/file?path=memory%2Fprazos.md"]]);
    expect(file("memory/prazos.md")).toBeNull();
    expect(config.drafts.any()).toBe(false);
    expect($("[aria-haspopup=menu]", file("MEMORY.md")!)).toBeNull();
  });

  it("starts a topic, saves it only when asked, and lists one left as a draft", async () => {
    await as("owner");
    const name = $<HTMLInputElement>("input", part("new")!)!;
    await type(name, "///");
    await press(button("New topic"));
    expect(part("new")!.textContent).toContain("Give the topic a name");
    await type(name, "clientes");
    await press(button("New topic"));
    expect(area().value).toContain("title: clientes");
    expect(wrote()).toEqual([]);
    await type(area(), "Acme pays late.");
    await press(button("Close", modal()!));
    expect(file("memory/clientes.md")!.textContent).toContain("Draft");
    await press($("button", file("memory/clientes.md")!));
    expect(area().value).toBe("Acme pays late.");
    await press(button("Save", modal()!));
    expect(files["memory/clientes.md"]).toBe("Acme pays late.");
  });

  it("never writes over a topic that already has that name", async () => {
    await as("owner");
    await type($<HTMLInputElement>("input", part("new")!)!, "prazos");
    await press(button("New topic"));
    expect(area().value).toBe("Five days.");
  });

  it("edits the notes of the conversation without losing what was typed", async () => {
    await as("owner");
    await press($("button", part("thread")!));
    expect(card()!.textContent).toContain("Waits for the quote.");
    await press(button("Edit", card()!));
    await type(area(), "Mine.");
    thread.text = "The bot's.";
    await press(button("Save", modal()!));
    expect(area().value).toBe("Mine.");
    await press(button("Overwrite with mine", modal()!));
    expect(thread.text).toBe("Mine.");
  });

  it("says while it is typed that it is not saved, and that closing keeps it", async () => {
    await as("owner");
    await press($("button", part("thread")!));
    await press(button("Edit", card()!));
    expect(modal()!.textContent).not.toContain("Not saved yet");
    await type(area(), "Mine.");
    expect(modal()!.textContent).toContain("Not saved yet. If you close this, the text waits here until you leave the page.");
    await press(button("Close", modal()!));
    expect(part("thread")!.textContent).toContain("Draft");
  });

  it("still leads to notes left as a draft, of this conversation and of another, once they are not beside", async () => {
    await as("owner");
    config.drafts.set(NODE, draftField("memory", "thread:t1"), { text: "Mine.", base: hash("Waits for the quote.") });
    config.drafts.set(NODE, draftField("memory", "kept:thread:t2"), { text: "Older.", base: "" });
    chatOpen = false;
    await draw({ tasks: [...bot.tasks!, { threadId: "t2", title: "Invoices", createdAt: 2 }] as never });
    const rows = [...part("thread")!.querySelectorAll("li")];
    expect(rows.map((one) => one.textContent)).toEqual(["Notes of this conversationDraft", "Notes of InvoicesDraft"]);
    await press($("button", rows[0]!));
    await press(button("Edit", card()!));
    expect(area().value).toBe("Mine.");
    config.drafts.clear(NODE, draftField("memory", "thread:t1"));
    config.drafts.clear(NODE, draftField("memory", "kept:thread:t2"));
    await press(button("Close", modal()!));
    expect(part("thread")).toBeNull();
  });

  it("says the list did not load, and tries again", async () => {
    refuse["GET /api/bots/led/memory"] = [500, { error: "no" }];
    await as("owner");
    expect($("[data-load-failed]", host)).not.toBeNull();
    refuse = {};
    await press(button("Try again", host));
    expect(file("MEMORY.md")).not.toBeNull();
  });

  it("takes a change back in Changes", async () => {
    await as("owner");
    await press(button("Changes"));
    expect(modal()!.textContent).toContain("Ledger added 1 line to the prazos topic");
    await press(button("Undo", modal()!));
    expect(files["memory/prazos.md"]).toBe("Four days.");
    expect(modal()!.textContent).toContain("Put memory/prazos.md back the way it was.");
  });
});

describe("switches", () => {
  it("holds the memory switch during a turn, and says why", async () => {
    await as("owner");
    await draw({ busy: true });
    expect(toggle("on")!.getAttribute("aria-disabled")).toBe("true");
    expect(part("on")!.textContent).toContain("Stop this bot's turn before changing this setting.");
    await press(toggle("on"));
    expect(wrote()).toEqual([]);
    await draw({ busy: false });
    await press(toggle("on"));
    expect(wrote()).toEqual([["PATCH", "/api/bots/led", { memoryEnabled: false }]]);
    await press(button("Undo", part("on")!));
    expect(wrote().at(-1)).toEqual(["PATCH", "/api/bots/led", { memoryEnabled: true }]);
  });

  it("folds the upkeep away from the files, with the warning of a heavy bot left in sight", async () => {
    heavy = true;
    await as("owner");
    const care = part("care") as HTMLDetailsElement;
    expect([care.tagName, care.open, care.contains(toggle("upkeep")), care.contains(part("heavy")), care.contains(part("files"))]).toEqual(["DETAILS", false, true, false, false]);
    await as("viewer");
    expect(part("care")).toBeNull();
    expect(part("rooms")).not.toBeNull();
  });

  it("with memory off keeps the files and leaves out what needs it", async () => {
    await as("owner");
    await draw({ memoryEnabled: false } as Partial<Bot>);
    expect(part("files")).not.toBeNull();
    for (const name of ["upkeep", "about-me", "rooms", "model", "thread"]) expect(part(name), name).toBeNull();
  });

  it("with the upkeep off leaves out the tidy-up, its last run, the model and what it learns from", async () => {
    await as("owner");
    calls = [];
    await draw({ memoryUpkeep: false } as Partial<Bot>);
    expect(toggle("upkeep")!.getAttribute("aria-checked")).toBe("false");
    expect(button("Tidy up now", part("upkeep")!)).toBeUndefined();
    expect(part("upkeep")!.textContent).not.toContain("Archived 2 expired notes".toLowerCase());
    for (const name of ["about-me", "rooms", "model"]) expect(part(name), name).toBeNull();
  });

  it("switches the upkeep and what it learns about the person", async () => {
    await as("owner");
    await press(toggle("about-me"));
    await press(toggle("upkeep"));
    expect(wrote()).toEqual([["PATCH", "/api/bots/led", { memoryLearnAboutMe: false }], ["PATCH", "/api/bots/led", { memoryUpkeep: false }]]);
  });

  it("says group chats are for every bot, shows it before turning on, and turns off at once", async () => {
    await as("owner");
    expect(part("rooms")!.textContent).toMatch(/every bot/i);
    await press(toggle("rooms"));
    expect(wrote()).toEqual([]);
    expect(held).toBe(1);
    const asked = $("[data-studio-inline-preview]", part("rooms")!)!;
    expect(asked.textContent).toContain("For every bot");
    await press(button("Apply", asked));
    expect(wrote()).toEqual([["PATCH", "/api/config", { features: { roomMemoryCapture: true } }]]);
    expect(held).toBe(0);
    await draw();
    await press(toggle("rooms"));
    expect(wrote().at(-1)).toEqual(["PATCH", "/api/config", { features: { roomMemoryCapture: false } }]);
  });

  it("tidies up now, says what was done and reads the list again", async () => {
    heavy = true;
    await as("owner");
    expect(part("upkeep")!.textContent).toContain("Archived 2 expired notes".toLowerCase());
    expect(part("heavy")!.textContent).toContain("This bot loads a lot every turn.");
    heavy = false; files["memory/novo.md"] = "x";
    await press(button("Tidy up now"));
    expect(part("upkeep")!.textContent).toContain("Merged 3 duplicates.");
    expect(file("memory/novo.md")).not.toBeNull();
    expect(part("heavy")).toBeNull();
  });

  it("says when this bot's engine can't make the background call, of the upkeep and of the group chats", async () => {
    modelSteps = false;
    await as("owner");
    expect(part("upkeep")!.textContent).toContain("can't make the quick background model call upkeep uses");
    expect(part("rooms")!.textContent).toContain("can't make the background model call this needs");
  });

  it("says how many lines of MEMORY.md are not loaded once it is past its limit", async () => {
    over = true;
    await as("owner");
    expect(part("capacity")!.textContent).toContain("60 lines are not being loaded");
    expect(part("capacity")!.className).toContain("text-danger");
  });

  it("shows a memory to be reviewed, and what to do when it changed again", async () => {
    lending = { token: "k", changed: ["MEMORY.md"] };
    await as("owner");
    refuse["POST /api/bots/led/memory/reviewed"] = [409, { error: "since" }];
    await press(button("Mark reviewed"));
    expect(part("lending")!.textContent).toContain("changed again after you looked");
    refuse = {};
    await press(button("Mark reviewed"));
    expect(part("lending")).toBeNull();
  });
});

describe("your notes about this bot", () => {
  const notes = () => part("mine")!;
  const field = (label: string) => $<HTMLTextAreaElement>(`textarea[aria-labelledby="${[...notes().querySelectorAll("h3")].find((one) => one.textContent === label)!.id}"]`, notes())!;
  const show = () => press(button("Your notes about this bot", notes()));

  it("asks for nothing before they are opened", async () => {
    await as("owner");
    expect(calls.some(({ path }) => path.includes("/memory/mine"))).toBe(false);
    expect(notes().querySelector("textarea")).toBeNull();
    expect([notes().dataset.cardRow, notes().querySelector("[data-card-window]")?.textContent]).toEqual(["mine", "Your notes about this bot"]);
  });

  it("writes the person's own layer, never the bot's memory", async () => {
    await as("editor", []);
    await show();
    expect([field("Everywhere").value, field("reports").value]).toEqual(["Call me Lia.", "Short ones."]);
    await type(field("Everywhere"), "Call me Ana.");
    await act(async () => { field("Everywhere").focus(); field("Everywhere").blur(); });
    await settle();
    expect(wrote()).toEqual([["PUT", "/api/bots/led/memory/mine/file", { path: "MEMORY.md", text: "Call me Ana.", expectedHash: hash("Call me Lia.") }]]);
    expect(files["MEMORY.md"]).toBe("Pay on Fridays.");
    expect(denied).toEqual([]);
  });

  it("shows what changed in them and takes a change back", async () => {
    await as("owner");
    await show();
    await press(button("Undo", notes()));
    expect(wrote()).toEqual([["POST", "/api/bots/led/memory/mine/journal/o1/revert"]]);
    expect(field("Everywhere").value).toBe("Before.");
  });

  it("are tidied from there", async () => {
    await as("chatter");
    await show();
    await press(button("Tidy up now: your notes", notes()));
    expect(wrote()).toEqual([["POST", "/api/bots/led/memory/mine/tidy"]]);
    expect(field("Everywhere").value).toBe("Tidied.");
  });

  it("names its changes and its tidy-up apart from the bot's", async () => {
    await as("owner");
    await show();
    expect(notes().textContent).toContain("Changes in your notes");
    expect(button("Changes", notes())).toBeUndefined();
    expect(button("Tidy up now: your notes", notes())?.textContent).toBe("Tidy up now");
  });

  it("cannot be changed by who only sees the bot, who is told so instead of being offered what the server refuses", async () => {
    await as("viewer");
    await show();
    expect([field("Everywhere").readOnly, field("reports").readOnly]).toEqual([true, true]);
    expect([button("Undo", notes()), button("Tidy up now: your notes", notes())]).toEqual([undefined, undefined]);
    expect(notes().textContent).toContain("You can only see this bot, so your notes can't be changed here.");
    expect(wrote()).toEqual([]);
  });

  it("stay the person's to write when managing the bot opens no conversation", async () => {
    await as("manager");
    await show();
    expect(field("Everywhere").readOnly).toBe(false);
    expect(button("Undo", notes())).toBeDefined();
  });

  it("says a save failed as a save, not as a reading", async () => {
    await as("chatter");
    await show();
    refuse["PUT /api/bots/led/memory/mine/file"] = [500, { error: "down" }];
    await type(field("Everywhere"), "Call me Ana.");
    await act(async () => { field("Everywhere").focus(); field("Everywhere").blur(); });
    await settle();
    expect(notes().textContent).toContain("Couldn't save the memory file just now.");
    expect(notes().textContent).not.toContain("Couldn't read the memory file");
  });

  it.each(["chatter", "viewer"] as const)("is all the node has, and all it asks for, for %s of a bot whose resources are not told", async (who) => {
    hidden = true;
    await as(who);
    expect([...host.querySelectorAll<HTMLElement>("[data-memory-part]")].map((one) => one.dataset.memoryPart)).toEqual(["mine"]);
    expect(host.querySelector("[role=switch]")).toBeNull();
    expect(field("Everywhere").value).toBe("Call me Lia.");
    await draw({ busy: true });
    await draw({ busy: false });
    expect(calls.length).toBeGreaterThan(0);
    expect(calls.filter(({ path }) => !path.startsWith("/api/bots/led/memory/mine"))).toEqual([]);
  });

  it("says there the memory is off, and asks for nothing", async () => {
    hidden = true;
    await as("chatter");
    calls = [];
    await draw({ memoryEnabled: false } as Partial<Bot>);
    expect(host.textContent).toContain("It keeps nothing new");
    expect(calls).toEqual([]);
  });

  it("is not there with the memory off", async () => {
    await as("owner");
    await draw({ memoryEnabled: false } as Partial<Bot>);
    expect(part("mine")).toBeNull();
  });
});
