// @vitest-environment happy-dom
import { createElement as h } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { nodeId, type StudioView } from "../../../../shared/studio";
import { CONFIG_MATRIX, PROFILES, type Profile } from "@/testing/bot-config-matrix";
import { setLocale } from "@/lib/i18n";
import { setTeamPeople } from "@/state/team-people";
import { initialState, StoreContext, type AppState, type Bot } from "@/state/store";
import { createStudioConfig, OpenNodeContext, type StudioConfig } from "../open/studio-config";
import { settingsFor } from "@/lib/studio/config/find-setting";
import { BotCard } from "./BotCard";
import { useAsker } from "./use-asker";

const may = vi.hoisted(() => ({ holds: new Set<string>(), advanced: true }));
vi.mock("@/lib/use-permission", async (original) => ({ ...await original<object>(), useCan: (...all: string[]) => all.every((one) => may.holds.has(one)), useServerGrants: (one: string) => may.holds.has(one) }));
vi.mock("@/identity/use-identity", async (original) => ({ ...await original<object>(), useIdentity: () => ({ status: "server", me: { permissions: [...may.holds] } }) }));
vi.mock("@/lib/interface-mode", async (original) => ({ ...await original<object>(), useAdvancedMode: () => may.advanced }));

const ME = "p_aaaaaaaaaaaaaaaaaaaaaa", OTHER = "p_bbbbbbbbbbbbbbbbbbbbbb", ANA = "p_cccccccccccccccccccccc", BIA = "p_dddddddddddddddddddddd", NODE = nodeId("bot", "led");
const SETS_UP: readonly Profile[] = ["owner", "manager", "responsible", "personal-owner"];
const LEVEL: Partial<Record<Profile, "chat" | "view">> = { chatter: "chat", viewer: "view", connectors: "view", operator: "view" };

let container: HTMLDivElement, root: Root, config: StudioConfig, state: AppState, saved: Record<string, unknown>, writes: [string, unknown][], refused: string[], refuse: string | null, unread = 0, oneLine = false, engine: object = {}, setup: object = {}, vault: object = {}, webhooks: object[] = [], attempts: object[] = [], library: object = {}, driver = "claudeAgent", operators: { key: string; name: string }[] = [], botApi: Record<string, unknown> = {}, profile: Profile, dispatched: { type: string }[], connections: object = {};

function botOf(over: Partial<Bot> = {}): Bot {
  const level = LEVEL[profile] ?? "edit", personal = profile === "personal-owner";
  return {
    id: "led", threadId: "t1", name: "Ledger", title: "Buyer", description: "Compares prices", notifications: true, color: "green", unread: false, messages: [], tasks: [{ threadId: "t1", title: "Main", createdAt: 1 }],
    modelSelection: { instanceId: "claude", model: "opus" }, yourAccess: level, createdBy: profile === "owner" ? ME : OTHER, ...(personal && { defaultBot: { person: ME } }),
    ...(profile === "responsible" && { yourManage: true }), ...(profile === "manager" && { settingsOnly: true }), ...(!personal && { unitId: "pay" }), ...(level === "edit" && { access: { everyone: "none", people: { [ANA]: "chat" } } }), ...(level === "edit" && { soul: "Compare three suppliers.\nNever pay." }), ...over,
  } as Bot;
}
const VIEW = {
  root: "company", nodes: [{ id: "company", kind: "company", name: "Acme", can: [] }, { id: "unit:pay", kind: "unit", name: "Payables", can: [] }, { id: "unit:shop", kind: "unit", name: "Workshop", can: [] }, { id: NODE, kind: "bot", name: "Ledger", can: [] }], places: [{ node: NODE, parent: "company" }], links: [], work: [],
  items: [["mcp", "stock"], ["app", "gmail"], ["memory", "notes.md"]].map(([family, name]) => ({ id: `${family}:${name}`, holder: NODE, family, name, origin: { kind: "own" }, can: [] })),
} as unknown as StudioView;

let reading = VIEW;
/** The reading of who only edits the bot: its items are not told, only that they are withheld. */
const WITHHELD = { ...VIEW, items: [], nodes: VIEW.nodes.map((one) => (one.id === NODE ? { ...one, items: "withheld" as const } : one)) } as StudioView;
// The first round goes past a frame, which is when the card's second step comes.
const settle = async () => { for (let round = 0; round < 4; round++) { for (let turn = 0; turn < 40; turn++) await Promise.resolve(); await vi.advanceTimersByTimeAsync(round ? 0 : 20); flushSync(() => {}); } };
const draw = async (over: Partial<Bot> = {}, wait = true) => {
  const bot = botOf(over);
  state = { ...initialState, webhooks: ["manager", "responsible", "editor", "personal-owner"].includes(profile) ? webhooks : [], webhookAttempts: attempts, webhooksLoadState: "ready", bots: [bot, { ...bot, id: "other", name: "Other" }], instances: [{ instanceId: "claude", driverKind: driver, displayName: "Claude", lightModel: "haiku", snapshot: { state: "available" }, capabilities: { agentsMcp: true, browserMcp: true, ...engine }, models: { default: "opus", options: [{ id: "opus", label: "Opus" }, { id: "haiku", label: "Haiku" }] } }], config: { cacheKeepWarm: { enabled: false }, features: { singleLine: oneLine, browser: true }, team: { id: "t" }, tts: { provider: "openai", configured: true }, live: { configured: true, provider: "openai" }, browserEngine: { kind: "engine" }, toolGroups: ["images", "pages"], treg: { configured: true }, ...setup } } as unknown as AppState;
  const value = { state, dispatch: (action: { type: string }) => { dispatched.push(action); }, flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} };
  saved = { ...bot };
  flushSync(() => root.render(h(StoreContext.Provider, { value: value as never }, h(OpenNodeContext.Provider, { value: { slot: null, side: undefined, config, bring: () => {} } }, h(BotCard, { node: NODE, view: reading, config, hold: () => () => {} })))));
  if (wait) await settle();
};
/** What the matrix asks besides being who they are; connectors.manage is what makes that person who they are. */
const NEEDS = ["bots.trust", "providers.manage", "server.manage", "webhooks.create"];
const as = async (who: Profile, over: Partial<Bot> = {}, holds: readonly string[] = NEEDS) => {
  profile = who;
  may.holds = new Set([...holds, ...(who === "manager" ? ["bots.manage"] : []), ...(who === "connectors" ? ["connectors.manage"] : [])]);
  await draw(over);
};
const $ = <E extends HTMLElement = HTMLElement>(selector: string) => document.querySelector<E>(selector);
const press = async (element: HTMLElement | null) => { flushSync(() => element!.click()); await settle(); };
const button = (name: string, within: ParentNode = document) => [...within.querySelectorAll("button")].find((one) => one.textContent === name || one.getAttribute("aria-label") === name) ?? null;
const type = (element: HTMLInputElement | HTMLTextAreaElement, text: string) => flushSync(() => {
  Object.getOwnPropertyDescriptor(element instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype, "value")!.set!.call(element, text);
  element.dispatchEvent(new Event("input", { bubbles: true }));
});
const rows = () => [...document.querySelectorAll<HTMLElement>("[data-card-row]")].map((one) => one.dataset.cardRow!);

beforeEach(() => {
  vi.useFakeTimers();
  reading = VIEW;
  setLocale("en");
  may.advanced = true;
  config = createStudioConfig(); writes = []; refused = []; dispatched = []; refuse = null; unread = 0; oneLine = false; engine = {}; driver = "claudeAgent"; setup = {}; vault = { logins: [{ id: "l1", site: "bank.com", hosts: ["bank.com"], exactHost: false, username: "lia", password: "hunter2", hasTotp: false, source: "settings", bots: ["led"], createdAt: 1 }], secrets: [{ id: "s1", name: "Stripe key", value: "hunter2", source: "settings", bots: "all", createdAt: 1, updatedAt: 1 }, { id: "s2", name: "Not its own", source: "settings", bots: ["other"], createdAt: 1, updatedAt: 1 }] };
  webhooks = [{ id: "w1", botId: "led", name: "New order", enabled: true, deliveryCount: 2, prompt: "", createdAt: 1, updatedAt: 1 }, { id: "w2", botId: "other", name: "Not its own", enabled: true, deliveryCount: 0, createdAt: 1, updatedAt: 1 }];
  attempts = [{ id: "a1", webhookId: "w1", receivedAt: 5, outcome: "accepted", statusCode: 202, preview: "order 42" }];
  library = { pages: [{ threadId: "t1", messageId: "m1", at: 5, title: "Price page", url: "https://x/p" }], apps: [{ threadId: "t1", messageId: "m2", at: 4, title: "Calculator" }], files: [{ threadId: "t1", messageId: "m3", at: 3, attachments: [{ path: "/w/report.csv", kind: "file" }], links: [] }, { threadId: "t1", messageId: "m4", at: 1, attachments: [{ path: "/w/old.csv", kind: "file" }], links: [] }], folderFiles: [{ threadId: "t1", path: "/w/draft.txt", at: 9 }] };
  operators = [{ key: `person:${ANA}`, name: "Ana" }];
  connections = { items: [], requests: [] };
  botApi = { enabled: true, url: "https://acme.test/bot/led", callCount: 1, lastCalledAt: 1, calls: [] };
  setTeamPeople({ people: [{ key: ANA, email: "ana@x.test", name: "Ana", role: "member" }, { key: BIA, email: "bia@x.test", name: "Bia", role: "member" }] as never, me: { key: ME, email: "", name: "Lia", role: "member" } as never, admin: false, needsYou: [], perPerson: true });
  vi.stubGlobal("fetch", vi.fn(async (path: string, init?: RequestInit) => {
    const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
    if (/\/(overview|system-prompt|history|soul|capabilities)(\?|$)/.test(path) && !SETS_UP.includes(profile)) { refused.push(path); return reply(403, { error: "no" }); }
    if (path === "/api/org-library" && !may.holds.has("server.manage")) { refused.push(path); return reply(403, { error: "no" }); }
    if ((path === "/api/capability-profiles" || path.startsWith("/api/capability-profiles/")) && !may.holds.has("bots.manage") || path.startsWith("/api/browser-sites") && !may.holds.has("server.manage")) { refused.push(path); return reply(403, { error: "no" }); }
    if (path === "/api/org") return reply(200, { version: 1, structure: false, reach: "all", units: [{ id: "pay", parentId: null, name: "Payables", manages: true }, { id: "shop", parentId: null, name: "Workshop", manages: true }, { id: "sub", parentId: "pay", name: "Bills", manages: false }], movable: [{ id: "led", name: "Ledger", unitId: "pay" }] });
    if (path.startsWith("/api/studio/")) {
      const body = JSON.parse(String(init!.body)) as { mark?: string };
      writes.push([path, body]);
      const preview = { mark: "m", confirm: true, lines: ["Ledger goes to Workshop."], shown: [], gains: [], losses: [], hidden: false, undoable: true };
      return path.endsWith("/preview") ? reply(200, preview) : path.endsWith("/undo") ? reply(200, {}) : reply(200, { change: "c1", undoable: true });
    }
    if (path.endsWith("/operators")) {
      if (!oneLine || profile === "personal-owner") { refused.push(path); return reply(404, { error: "no" }); }
      const mayChange = ["manager", "responsible"].includes(profile);
      if (init?.method === "PUT") { const { seen, ...body } = JSON.parse(String(init.body)) as { operators: string[]; seen: string[] }; expect(seen, "what it goes over").toEqual(operators.map(({ key }) => key)); writes.push([path, body]); operators = body.operators.map((key) => ({ key, name: key.endsWith(ANA) ? "Ana" : "Bia" })); }
      return reply(200, { operators, mayChange, ...(mayChange && { connectable: [] }) });
    }
    if (path.endsWith("/access")) { const { seen, ...access } = JSON.parse(String(init!.body)) as { seen: object }; expect(seen, "what it goes over").toEqual(saved.access); writes.push([path, access]); if (refuse) return reply(400, { error: refuse }); saved = { ...saved, access }; return reply(200, { bot: saved }); }
    if (path.endsWith("/new-key")) { writes.push([path, null]); return reply(200, { ...botApi, canManage: true, key: "sk-planted-key" }); }
    if (path.endsWith("/bot-api")) { const canManage = [...SETS_UP, "editor"].includes(profile); if (init?.method === "POST") { writes.push([path, JSON.parse(String(init.body))]); botApi = { ...botApi, enabled: true }; } return reply(200, { ...botApi, canManage }); }
    if (path.endsWith("/library")) return reply(200, library);
    if (path === "/api/webhooks") return reply(200, { webhooks, attempts, ingress: { available: true } });
    if (path.startsWith("/api/webhooks/")) { const body = JSON.parse(String(init!.body)) as object; writes.push([path, body]); webhooks = webhooks.map((one) => ({ ...one, ...body })); return reply(200, { webhook: webhooks[0] }); }
    if (path.endsWith("/history/rollback")) { writes.push([path, JSON.parse(String(init!.body))]); return reply(200, {}); }
    if (path === "/api/bots/led/connections") return "items" in connections ? reply(200, connections) : reply(500, {});
    if (path.startsWith("/api/bots/led/connection-requests/")) { writes.push([path, JSON.parse(String(init!.body))]); return reply(200, {}); }
    if (path === "/api/vault") return reply(200, vault);
    if (path.startsWith("/api/vault/")) { writes.push([`${init?.method} ${path}`, null]); vault = { logins: [], secrets: [] }; return reply(200, {}); }
    if (path === "/api/capability-profiles") return reply(200, { profiles: [{ id: "support", off: ["pages"], measured: true, altered: false, bots: [{ id: "led", name: "Ledger", keeps: [] }, { id: "b2", name: "Two", keeps: [] }, { id: "b3", name: "Three", keeps: [] }] }] });
    if (path.startsWith("/api/capability-profiles/")) { const body = JSON.parse(String(init!.body)) as { off: string[] }; writes.push([path, body]); return reply(200, { profile: { id: "support", off: body.off, measured: true, altered: true } }); }
    if (path.endsWith("/capabilities")) return reply(200, { capabilities: ["memory", "research", "images", "pages"].map((id) => ({ id, on: true, tokens: 10, calls: 3, refused: 0 })), mcpCalls: {}, since: "2026-12-01" });
    if (path.endsWith("/network")) {
      if (!SETS_UP.includes(profile)) { refused.push(path); return reply(403, { error: "no" }); }
      return reply(200, ["manager", "responsible"].includes(profile) ? { networkAllow: ["example.com"] } : { restricted: true });
    }
    if (path.startsWith("/api/bots/led/tasks/")) { writes.push([path, JSON.parse(String(init!.body))]); return reply(200, {}); }
    if (path.startsWith("/api/bots?")) return unread-- > 0 ? reply(503, { error: "Not reading now." }) : reply(200, { bots: [saved] });
    if (path.endsWith("/overview")) return reply(200, { who: { name: "", title: "", blurb: "", soulLead: "" }, does: [], reaches: [], wont: ["Won't act on a schedule."], recent: [{ at: 1, summary: "Changed the instructions" }], setup: [{ id: "folder", label: "Folder", done: false, section: "access" }, { id: "soul", label: "Soul", done: false, section: "soul" }] });
    if (path.endsWith("/system-prompt")) return reply(200, { sections: [], total: 0 });
    if (path.endsWith("/soul")) return reply(200, { soul: saved.soul, revision: "r", bytes: 3, limit: 24_000, file: "/x/SOUL.md", drift: Boolean(saved.soulDrift), fileText: "From the file" });
    if (path === "/api/bots/led/history?limit=100") return reply(200, { rows: [{ id: "h1", at: 1, actor: "Lia", via: "web", field: "soul", summary: "Changed the instructions", canRestore: true }], revision: "r" });
    if (path.includes("/history")) return reply(200, { rows: [], revision: "r" });
    if (path === "/api/bots/led" && init?.method === "PATCH") {
      const body = JSON.parse(String(init.body)) as Record<string, unknown>;
      writes.push([path, body]);
      if (refuse) return reply(400, { error: refuse });
      saved = { ...saved, ...body };
      return reply(200, { bot: saved });
    }
    return reply(200, {});
  }));
  container = document.body.appendChild(document.createElement("div"));
  root = createRoot(container);
});
afterEach(() => { flushSync(() => root.unmount()); container.remove(); setTeamPeople(null); vi.useRealTimers(); vi.unstubAllGlobals(); });

/** The rows of the matrix this step draws, by where the card shows them. */
const DRAWN: Record<string, string> = {
  "overview.missing": "missing", "overview.prompt": "prompt", "identity.avatar": "avatar", "identity.name": "name", "identity.description": "description",
  "soul.text": "instructions", "soul.reply-style": "style", "model.default": "model", "model.fallback": "fallback", "model.check-work": "check", "model.light-turns": "light", "model.cache": "cache",
  "access.where": "where", "access.cloud": "cloud", "access.open-computer": "computer", "access.browser": "browser", "access.browser-logins": "logins",
  "access.capabilities": "capabilities", "access.team-files": "team-files", "access.always": "always", "access.network": "network", "vault.items": "vault",
  "permissions.mode": "approval", "permissions.free": "approval", "permissions.commands": "commands", "permissions.sends": "sends",
  "voice.voice": "voice", "voice.live": "live", "voice.service": "service", "voice.notifications": "notifications",
  "people.access": "people", "people.unit": "unit", "people.operators": "operators", "access.bot-api": "bot-api", "access.webhooks": "webhooks",
  "library.items": "library", "library.message": "library", "library.every-bot": "library", "overview.recent": "history", "records.history": "history", "records.usage": "usage",
  "panel.threads": "threads",
};

// The card comes in two steps: what is at its top in the frame of the click, the blocks below in the next one (T15).
describe("the card in two steps", () => {
  const card = () => $("[data-bot-card]")!;
  const opened = async () => { profile = "owner"; may.holds = new Set(NEEDS); await draw({}, false); };

  it("draws the top at once, says it is busy, and the rest after the next frame, in the same order", async () => {
    await opened();
    expect(card().getAttribute("aria-busy")).toBe("true");
    expect(rows()).toContain("name");
    expect(rows()).not.toContain("model");
    const first = rows();
    await settle();
    expect(card().hasAttribute("aria-busy")).toBe(false);
    expect(rows()).toContain("model");
    expect(rows().filter((row) => first.includes(row))).toEqual(first);
    for (const row of first) expect(rows().indexOf(row), row).toBeLessThan(rows().indexOf("model"));
  });

  // The chip is how the person gets to their own notes where the bot's resources are not told.
  it("offers the memory of a withheld bot from the first step, and keeps it", async () => {
    reading = WITHHELD;
    profile = "chatter"; may.holds = new Set(NEEDS); await draw({}, false);
    const chip = () => [...$("[data-card-families]")!.querySelectorAll("button")].map((one) => one.textContent);
    expect(card().getAttribute("aria-busy")).toBe("true");
    expect(chip()).toEqual(["Memory"]);
    await settle();
    expect(chip()).toEqual(["Memory"]);
  });

  it("keeps room for the rest, down to where the person had read", async () => {
    config.seen.set("card:led", { height: 900, top: 640 });
    await opened();
    expect($("[data-card-pending]")!.style.height).toBe("calc(640px + 100vh)");
    await settle();
    expect($("[data-card-pending]")).toBeNull();
  });

  it("comes whole in a tab in the background, where no frame is drawn", async () => {
    vi.stubGlobal("requestAnimationFrame", () => 0);
    await opened();
    await vi.advanceTimersByTimeAsync(100);
    flushSync(() => {});
    expect(card().hasAttribute("aria-busy")).toBe(false);
    expect(rows()).toContain("model");
  });
});

describe("who sees what", () => {
  it.each(PROFILES.flatMap((who) => [[who, "advanced"], [who, "simple"]] as const))("draws for %s, in %s, the rows of the matrix, no empty block, and asks for nothing it is refused", async (who, mode) => {
    may.advanced = mode === "advanced";
    oneLine = true;
    await as(who);
    const shown = rows();
    for (const [id, row] of Object.entries(DRAWN)) {
      const { sees, changes, mode: only } = CONFIG_MATRIX.find((one) => one.id === id)!;
      // Who edits the bot switches its capabilities, though how much each was used is not theirs to read.
      const people = id === "access.capabilities" ? [...sees!, ...changes!] : sees!;
      // The call service shows in Simple only once one was chosen.
      if (id === "voice.service" && mode === "simple") continue;
      expect([id, shown.includes(row)]).toEqual([id, people.includes(who) && (only === undefined || only === mode)]);
    }
    for (const block of document.querySelectorAll("[data-card-block]")) expect(block.querySelector("[data-card-row]"), block.outerHTML.slice(0, 80)).not.toBeNull();
    expect(refused).toEqual([]);
  });

  it.each(PROFILES)("lets %s change only what the route takes from them", async (who) => {
    oneLine = true;
    await as(who);
    for (const [id, row] of Object.entries(DRAWN)) {
      const { changes } = CONFIG_MATRIX.find((one) => one.id === id)!, drawn = $(`[data-card-row="${row}"]`);
      if (!drawn || ["missing", "prompt", "history", "threads"].includes(row)) continue;
      expect([id, drawn.querySelector("button:not([data-card-read]), input, textarea, select") !== null]).toEqual([id, changes!.includes(who)]);
    }
  });

  it("adds rows in Advanced and takes none away", async () => {
    may.advanced = false;
    await as("owner");
    const simple = rows();
    may.advanced = true;
    await as("owner", { title: "Buyer." });
    expect(rows().filter((row) => !simple.includes(row)).toSorted()).toEqual(["cache", "prompt", "service", "usage"]);
    expect(simple.filter((row) => !rows().includes(row))).toEqual([]);
  });

  it("shows no words of a conversation to who manages the bot and does not read it, nor offers one", async () => {
    await as("manager", { messages: [{ id: "m", role: "bot", text: "SECRET-WORDS", at: 1 }] } as never);
    expect(container.innerHTML).not.toContain("SECRET-WORDS");
    expect(button("Talk")).toBeNull();
    await as("owner");
    expect(button("Talk")).not.toBeNull();
  });
});

describe("its conversations", () => {
  const two = { tasks: [{ threadId: "t1", title: "Main", createdAt: 1 }, { threadId: "t2", title: "Prices of May", createdAt: 2, updatedAt: 9 }] } as never;

  it.each([["t2", "another one"], ["t1", "the one the bot is at"]])("opens %s, %s, in the chat and lets go of the list", async (thread) => {
    await as("chatter", two);
    expect($('[data-card-row="threads"]')!.textContent).toContain("Prices of May");
    await press(button("Threads", $('[data-card-row="threads"]')!));
    const list = $("[data-studio-modal]")!;
    expect([...list.querySelectorAll<HTMLElement>("[data-conversation]")].map((one) => one.dataset.conversation).toSorted()).toEqual(["t1", "t2"]);
    await press(list.querySelector<HTMLElement>(`[data-conversation="${thread}"] button`));
    expect(dispatched).toContainEqual({ type: "switchTask", botId: "led", threadId: thread });
    expect($("[data-studio-modal]")).toBeNull();
  });

  it("starts a new one", async () => {
    await as("chatter", two);
    await press(button("Threads", $('[data-card-row="threads"]')!));
    await press($("[data-studio-modal] [data-conversations-new]"));
    expect(dispatched).toContainEqual({ type: "newTask", botId: "led" });
    expect($("[data-studio-modal]")).toBeNull();
  });
});

describe("the bot as a whole", () => {
  it.each(PROFILES)("offers %s to make a picture only when the server makes it for them", async (who) => {
    await as(who);
    const avatar = $('[data-card-row="avatar"] button');
    if (!avatar) return expect(CONFIG_MATRIX.find(({ id }) => id === "identity.avatar")!.changes).not.toContain(who);
    await press(avatar);
    expect($("[data-studio-modal] [data-avatar-tab=generate]") !== null).toBe(CONFIG_MATRIX.find(({ id }) => id === "identity.picture")!.changes!.includes(who));
  });

  it("says where it came from to who only sees it", async () => {
    await as("viewer", { installedPackage: { id: "p", name: "Buyer kit", version: "1.0.0", source: "org" } } as never);
    expect(rows()).toContain("package");
    expect(refused).toEqual([]);
  });

  it.each([["personal-owner", true], ["editor", false]] as const)("hides one's own DmzBot from the menu (%s: %s)", async (who, offered) => {
    await as(who);
    const menu = $("[data-bot-card] [aria-haspopup=menu]")!;
    flushSync(() => menu.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 })));
    await press(menu);
    expect([...document.querySelectorAll("[role^=menuitem]")].some((one) => one.textContent!.includes("Hide"))).toBe(offered);
  });

  it.each(["owner", "responsible"] as const)("asks before deleting the bot, and deletes on the yes (%s)", async (who) => {
    await as(who);
    const menu = $("[data-bot-card] [aria-haspopup=menu]")!;
    flushSync(() => menu.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 })));
    await press(menu);
    await press([...document.querySelectorAll<HTMLElement>("[role^=menuitem]")].find((one) => one.textContent!.trim() === "Delete")!);
    expect(document.body.textContent).toContain("Delete Ledger?");
    expect(dispatched).toEqual([]);
    await press([...document.querySelectorAll<HTMLElement>("[role=alertdialog] button, [role=dialog] button")].find((one) => one.textContent!.trim() === "Delete")!);
    expect(dispatched).toContainEqual({ type: "deleteBot", botId: "led" });
  });

  it("leads to what waits for a yes, and only who may answer it", async () => {
    const asked = { activity: "waiting-on-you", tasks: [{ threadId: "t1", title: "Main", createdAt: 1, activity: "waiting-on-you" }] };
    await as("chatter", asked as never);
    await press(button("Answer what waits for you"));
    expect(dispatched.map(({ type }) => type)).toContain("select");
    await as("viewer", asked as never);
    expect(rows()).not.toContain("waiting");
  });
});

describe("changing in place", () => {
  it.each([["name", "Quotes", { name: "Quotes" }, { name: "Ledger" }], ["description", "Asks three", { description: "Asks three" }, { description: "Compares prices" }]])("saves the %s where it is, and undoes it", async (row, text, put, back) => {
    await as("editor");
    await press($(`[data-card-row="${row}"] button`));
    type($<HTMLInputElement>(`[data-card-row="${row}"] :is(input, textarea)`)!, text);
    expect(config.drafts.any()).toBe(true);
    await press(button("Save", $(`[data-card-row="${row}"]`)!));
    expect(writes.map(([, body]) => body)).toEqual([put]);
    expect(config.drafts.any()).toBe(false);
    await press(button("Undo"));
    expect(writes.at(-1)![1]).toEqual(back);
  });

  it("keeps what was typed when it is refused, and when the card goes and comes back", async () => {
    await as("editor");
    await press($('[data-card-row="description"] button'));
    type($<HTMLTextAreaElement>('[data-card-row="description"] textarea')!, "Too bold");
    refuse = "Not that";
    await press(button("Save", $('[data-card-row="description"]')!));
    expect($('[data-card-row="description"] [role=alert]')!.textContent).toContain("Not that");
    flushSync(() => root.render(null));
    await draw();
    expect($<HTMLTextAreaElement>('[data-card-row="description"] textarea')!.value).toBe("Too bold");
    await press(button("Cancel", $('[data-card-row="description"]')!));
    expect(config.drafts.any()).toBe(false);
  });

  it("draws no row for a setting the model does not have", async () => {
    await as("editor");
    expect(rows()).not.toContain("effort");
    for (const row of document.querySelectorAll("[data-card-row]")) expect(row.childElementCount, (row as HTMLElement).dataset.cardRow).toBeGreaterThan(0);
  });

  it("sends a choice of the reused settings by the bot's route, with its undo", async () => {
    await as("editor");
    await press($('[data-card-row="light"] [role=switch]'));
    expect(writes.map(([, body]) => body)).toEqual([{ lightPeerTurns: true }]);
    expect(dispatched.filter(({ type }) => type === "updateBot")).toEqual([]);
    await press(button("Undo"));
    expect(writes.at(-1)![1]).toEqual({ lightPeerTurns: false });
  });
});

describe("the model", () => {
  const OWN = [{ threadId: "t1", title: "Main", createdAt: 1, modelSelection: { instanceId: "claude", model: "haiku" }, followsBotModel: false }, { threadId: "t2", title: "Other", createdAt: 1, modelSelection: { instanceId: "claude", model: "haiku" }, followsBotModel: false }];
  const EFFORTS = { effortLevels: ["low", "high"] };
  const pick = () => press(button("High", $('[data-card-row="effort"]')!));

  it("says how many conversations are on another one, and leaves them there", async () => {
    engine = EFFORTS;
    await as("editor", { tasks: OWN } as never);
    expect($('[data-card-row="model"]')!.textContent).toContain("2 ");
    expect($('[data-card-row="model"] [data-switch-them-too]')).not.toBeNull();
    await pick();
    expect(writes.at(-1)![1]).toEqual({ modelSelection: { instanceId: "claude", model: "opus", effort: "high" }, keepThreadModels: true });
    await press(button("Undo"));
    expect(writes.at(-1)![1]).toEqual({ modelSelection: { instanceId: "claude", model: "opus" }, keepThreadModels: true });
  });

  it("holds for the person's line where each has one, even with another conversation open", async () => {
    engine = EFFORTS; oneLine = true;
    await as("editor", { tasks: OWN, threadId: "t2", mainThreadId: "t1" } as never);
    await pick();
    expect(writes.at(-1)![1]).toEqual({ modelSelection: { instanceId: "claude", model: "opus", effort: "high" }, threadId: "t1" });
    await press(button("Undo"));
    // The model the line had of its own comes back with the bot's.
    expect(writes.slice(-2)).toEqual([["/api/bots/led", { modelSelection: { instanceId: "claude", model: "opus" }, threadId: "t1" }], ["/api/bots/led/tasks/t1", { modelSelection: { instanceId: "claude", model: "haiku" } }]]);
  });

  it("names no conversation for who does not read them", async () => {
    engine = EFFORTS; oneLine = true;
    await as("manager", { mainThreadId: "t1" } as never);
    await pick();
    expect(writes.at(-1)![1]).toMatchObject({ keepThreadModels: true });
    expect(writes.at(-1)![1]).not.toHaveProperty("threadId");
  });
});

describe("the instructions", () => {
  it("open in a window, keep the text not saved, and save it whole", async () => {
    await as("editor");
    expect($('[data-card-row="instructions"]')!.textContent).toContain("Compare three suppliers.");
    await press($('[data-card-row="instructions"] button'));
    const text = $<HTMLTextAreaElement>("[data-studio-modal] textarea")!;
    type(text, "Compare five.");
    expect(writes).toEqual([]);
    await press(button("Close", $("[data-studio-modal]")!));
    expect($("[data-studio-modal]")).toBeNull();
    await press($('[data-card-row="instructions"] button'));
    expect($<HTMLTextAreaElement>("[data-studio-modal] textarea")!.value).toBe("Compare five.");
    await press(button("Save", $("[data-studio-modal]")!));
    expect(writes.map(([, body]) => body)).toEqual([{ soul: "Compare five." }]);
    expect(refused).toEqual([]);
  });

  it("keep even a text over the limit, and do not save it", async () => {
    await as("owner");
    await press($('[data-card-row="instructions"] button'));
    type($<HTMLTextAreaElement>("[data-studio-modal] textarea")!, "x".repeat(60_000));
    await press(button("Close", $("[data-studio-modal]")!));
    await press($('[data-card-row="instructions"] button'));
    expect($<HTMLTextAreaElement>("[data-studio-modal] textarea")!.value).toHaveLength(60_000);
    expect(button("Save", $("[data-studio-modal]")!)!.disabled).toBe(true);
  });

  it("changed outside the app say so on the row and in the window", async () => {
    await as("owner", { soulDrift: true });
    expect($('[data-card-row="instructions"]')!.textContent).toContain("changed outside");
    await press($('[data-card-row="instructions"] button'));
    expect($("[data-studio-modal]")!.textContent).toContain("From the file");
  });
});

describe("what it has", () => {
  it.each([true, false])("opens the node of each family (advanced: %s)", async (advanced) => {
    may.advanced = advanced;
    await as("owner");
    const line = $("[data-card-families]")!;
    expect(line.textContent).toContain("Tools · 2");
    await press([...line.querySelectorAll("button")].find((one) => one.textContent!.startsWith("Memory"))!);
    expect(config.nodes.of(NODE)).toBe("memory");
  });

  it.each(["chatter", "viewer"] as const)("offers %s the Memory alone, for their own notes, where what the bot has is not told", async (who) => {
    reading = WITHHELD;
    await as(who);
    const line = $("[data-card-families]")!;
    expect([...line.querySelectorAll("button")].map((one) => one.textContent)).toEqual(["Memory"]);
    expect($("[data-bot-card]")!.textContent).toContain("You can't see this bot's resources");
    await press(line.querySelector("button"));
    expect(config.nodes.of(NODE)).toBe("memory");
  });

  it("offers the Memory alone there even where a channel is linked to the bot", async () => {
    reading = { ...WITHHELD, links: [{ from: "channel:tg", to: NODE, kind: "channel" }] } as unknown as StudioView;
    await as("chatter");
    expect([...$("[data-card-families]")!.querySelectorAll("button")].map((one) => one.textContent)).toEqual(["Memory"]);
  });

  it("offers no Memory there with the memory off", async () => {
    reading = WITHHELD;
    await as("chatter", { memoryEnabled: false });
    expect($("[data-card-families]")?.querySelector("button") ?? null).toBeNull();
  });

  it("counts what it has before the items come", async () => {
    const { items, nodes } = VIEW;
    try {
      Object.assign(VIEW, { items: [], nodes: nodes.map((one) => (one.id === NODE ? { ...one, has: { mcp: ["stock"], app: ["gmail"], memory: ["notes.md"] } } : one)) });
      await as("owner");
      expect($("[data-card-families]")!.textContent).toContain("Tools · 2");
    } finally { Object.assign(VIEW, { items, nodes }); }
  });

  it("opens the field of a step that is missing", async () => {
    await as("owner");
    const steps = [...document.querySelectorAll<HTMLElement>('[data-card-row="missing"] li button')];
    await press(steps[1]!);
    expect($("[data-studio-modal] textarea")).not.toBeNull();
    await press(button("Close", $("[data-studio-modal]")!));
    await press(steps[0]!);
    expect(config.nodes.of(NODE)).toBe("folders");
  });
});

const modal = () => $("[data-studio-modal]");
const row = (id: string) => $(`[data-card-row="${id}"]`)!;
const last = () => writes.at(-1)?.[1];
const choose = async (within: ParentNode, value: string) => {
  const select = within.querySelector<HTMLSelectElement>("select")!;
  flushSync(() => { Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!.call(select, value); select.dispatchEvent(new Event("change", { bubbles: true })); });
  await settle();
};
const preview = () => $("[data-studio-inline-preview]");

describe("where it works", () => {
  it.each([["editor", "/srv/work", "/srv/work"], ["editor", undefined, "the home folder"], ["chatter", "/srv/work", null], ["viewer", "/srv/work", null]] as const)("says the folder to %s where the bot's resources are withheld (%s)", async (who, cwd, said) => {
    reading = WITHHELD;
    await as(who, { cwd });
    const folder = $('[data-card-row="folder"]');
    if (said === null) return expect(folder).toBeNull();
    expect(folder!.textContent).toContain(said);
    expect(folder!.querySelector("button, input")).toBeNull();
  });

  it("leaves the folder to its node where the resources are told", async () => {
    await as("manager", { cwd: "/srv/work" });
    expect($('[data-card-row="folder"]')).toBeNull();
  });

  it("takes the place at once, with its undo, and says it to who may not change it", async () => {
    await as("manager");
    await press(row("where").querySelector('[data-panel-choice="browser"]'));
    expect(last()).toEqual({ computer: "browser", browser: true });
    await press(button("Undo", row("where")));
    expect(last()).toEqual({ computer: null, browser: true });
    await as("manager", {}, []);
    expect(row("where").querySelector("button")).toBeNull();
    expect(row("where").textContent).toContain("Let it choose");
  });

  it.each([["manager", NEEDS, true], ["responsible", NEEDS, true], ["manager", [], false], ["editor", NEEDS, false]] as const)("shows %s the server's alias only when they manage where it runs", async (who, holds, shown) => {
    await as(who, { cloudBackend: "vps", ...(who !== "editor" && { vpsAlias: "acme-host" }) }, holds);
    expect(container.innerHTML.includes("acme-host")).toBe(who !== "editor");
    const edit = row("cloud").querySelector("button");
    expect(edit !== null).toBe(shown);
    if (!edit) return;
    await press(edit);
    expect(modal()!.querySelector<HTMLInputElement>("input")!.value).toBe("acme-host");
  });

  it("holds the browser and the cloud during a turn, and says why", async () => {
    await as("manager", { busy: true, cloudBackend: "vps" });
    expect(row("browser").querySelector<HTMLButtonElement>("[role=switch]")!.disabled).toBe(true);
    expect(row("browser").textContent).toContain("while the bot is working");
    await press(row("cloud").querySelector("button"));
    expect(modal()!.querySelector("fieldset")!.disabled).toBe(true);
    expect(modal()!.textContent).toContain("while the bot is working");
  });

  it("says where the bot works right now when that is not the place chosen", async () => {
    await as("owner", { computer: "cloud", tasks: [{ threadId: "t1", title: "Main", createdAt: 1, surface: "browser" }] } as never);
    expect(row("computer").textContent).toContain("Right now: Browser");
  });

  it("opens this bot's screen", async () => {
    await as("owner", { busy: true });
    expect(row("computer").textContent).toContain("Working");
    await as("owner");
    expect(row("computer").textContent).toContain("Asleep");
    await press(row("computer").querySelector("button"));
    expect(dispatched).toContainEqual({ type: "toggleComputer", open: true, botId: "led" });
  });
});

describe("what it may do alone", () => {
  it("asks first for a freer level, and not for a stricter one", async () => {
    await as("manager", { approvalMode: "auto" });
    await choose(row("approval"), "full");
    expect(writes).toEqual([]);
    expect(preview()!.textContent).toContain("every conversation");
    await press(button("Cancel", preview()!));
    expect([writes, preview()]).toEqual([[], null]);
    await choose(row("approval"), "full");
    await press(button("Apply", preview()!));
    expect(last()).toEqual({ approvalMode: "full", applyToAllThreads: true });
    await press(button("Undo", row("approval")));
    expect(last()).toEqual({ approvalMode: "auto", applyToAllThreads: true });
    await choose(row("approval"), "ask");
    expect(preview()).toBeNull();
    expect(last()).toEqual({ approvalMode: "ask", applyToAllThreads: true });
    // Another person's conversation may have been stricter all along: an undo opens none.
    await press(button("Undo", row("approval")));
    expect(last()).toEqual({ approvalMode: "auto" });
  });

  it("shows a saved Antigravity Auto as Ask, and saves nothing by showing it", async () => {
    driver = "antigravityAgent";
    await as("manager", { approvalMode: "auto" });
    expect(row("approval").querySelector("select")!.value).toBe("ask");
    expect(writes).toEqual([]);
  });

  it("offers the free levels only to who is trusted with them, and leaves a custom one alone", async () => {
    await as("responsible", { approvalMode: "ask" }, []);
    expect([...row("approval").querySelectorAll("option")].map((one) => one.value)).toEqual(["ask", "edits", "auto"]);
    await as("responsible", { approvalMode: "custom" }, []);
    expect(row("approval").querySelector("select")).toBeNull();
    expect(row("approval").textContent).toContain("administrator");
  });

  it("offers no undo that would be refused", async () => {
    await as("responsible", { approvalMode: "full", alwaysAllow: ["Bash", "Read"] }, []);
    await choose(row("approval"), "ask");
    expect(last()).toEqual({ approvalMode: "ask", applyToAllThreads: true });
    expect(button("Undo", row("approval"))).toBeNull();
    await press(row("always").querySelector("button"));
    await press(button("Remove Bash from always allowed", modal()!));
    expect(last()).toEqual({ alwaysAllow: ["Read"] });
    expect(button("Undo", modal()!)).toBeNull();
  });

  it("asks before it sends in the person's name without asking, and goes back to asking at once", async () => {
    await as("manager", { approvalMode: "ask" });
    await press(button("Send without asking", row("sends")));
    expect(writes).toEqual([]);
    await press(button("Apply", preview()!));
    expect(last()).toEqual({ outbound: { policy: "allow" } });
    await as("manager", { approvalMode: "ask", outbound: { policy: "allow" } });
    await press(button("Ask every time", row("sends")));
    expect([last(), preview()]).toEqual([{ outbound: { policy: "ask" } }, null]);
  });

  it.each(["owner", "personal-owner", "editor"] as const)("shows %s what it does with sends, with nothing to press", async (who) => {
    await as(who, { approvalMode: "ask" });
    expect(row("sends").textContent).toContain("Ask every time");
    expect(row("sends").querySelector("button")).toBeNull();
  });

  it("lists what is always allowed to who edits it, without a way to remove it", async () => {
    await as("editor", { alwaysAllow: ["Bash"] });
    await press(row("always").querySelector("button"));
    expect(modal()!.textContent).toContain("Bash");
    expect(button("Remove Bash from always allowed", modal()!)).toBeNull();
  });

  it("switches a capability at once, with its undo, and holds memory during a turn", async () => {
    await as("owner", { busy: true });
    await press(row("capabilities").querySelector("button"));
    expect(modal()!.querySelector<HTMLButtonElement>('[data-capability="memory"] [role=switch]')!.disabled).toBe(true);
    await press(modal()!.querySelector('[data-capability="images"] [role=switch]'));
    expect(last()).toEqual({ toolsOff: ["images"] });
    expect(button("Undo", modal()!)).not.toBeNull();
  });

  it("switches capabilities for who edits, without asking for the numbers, nor offering memory", async () => {
    await as("editor");
    await press(row("capabilities").querySelector("button"));
    expect([...modal()!.querySelectorAll<HTMLElement>("[data-capability]")].map((one) => one.dataset.capability)).toEqual(expect.arrayContaining(["images", "pages"]));
    expect(modal()!.querySelector('[data-capability="memory"]')).toBeNull();
    expect(modal()!.querySelector("[role=alert]")).toBeNull();
    expect(refused).toEqual([]);
  });

  it("says how many bots a profile reaches: turning one on waits for a yes, turning one off holds at once", async () => {
    await as("manager", { capabilityProfile: "support" });
    await press(row("capabilities").querySelector("button"));
    await press(button("Adjust the profile", modal()!));
    const at = (id: string) => modal()!.querySelector<HTMLElement>(`[data-profile-capability="${id}"] [role=switch]`);
    await press(at("pages"));
    expect(writes).toEqual([]);
    expect(preview()!.textContent).toContain("3 bots");
    await press(button("Apply", preview()!));
    expect(writes).toEqual([["/api/capability-profiles/support", { off: [] }]]);
    await press(at("images"));
    expect(preview()).toBeNull();
    expect(last()).toEqual({ off: ["images"] });
  });

  it.each([["manager", true, true], ["manager", false, false], ["editor", true, false]] as const)("has the exact list of tools in the same window (%s, advanced %s: %s)", async (who, advanced, changes) => {
    may.advanced = advanced;
    await as(who, { toolScope: { deny: ["mcp:mail:send"] } });
    await press(row("capabilities").querySelector("button"));
    expect(modal()!.textContent!.includes("Tool selection")).toBe(advanced);
    expect(modal()!.querySelector("textarea") !== null).toBe(changes);
  });

  it("tells who only sees the bot whether it searches the web on the company's account", async () => {
    await as("viewer", { xResearch: false });
    expect(row("research").textContent).toContain("Off");
  });

  it("asks for the network list only of who is answered", async () => {
    await as("responsible");
    expect(row("network").textContent).toContain("1");
    await press(row("network").querySelector("button"));
    expect(modal()!.textContent).toContain("example.com");
  });
});

describe("its vault", () => {
  it("counts what this bot uses, and never shows a value", async () => {
    await as("connectors");
    expect(row("vault").textContent).toContain("2");
    await press(row("vault").querySelector("button"));
    expect(modal()!.textContent).toContain("Stripe key");
    expect(modal()!.textContent).not.toContain("Not its own");
    await press(button("Change Stripe key", modal()!));
    expect(document.documentElement.outerHTML).not.toContain("hunter2");
    expect([...document.querySelectorAll("input")].some((one) => one.value.includes("hunter2"))).toBe(false);
  });

  it("asks before deleting a secret, as a step of the same window", async () => {
    await as("connectors");
    await press(row("vault").querySelector("button"));
    await press(button("Delete Stripe key", modal()!));
    expect(writes).toEqual([]);
    expect(document.querySelectorAll("[data-studio-modal]")).toHaveLength(1);
    expect(modal()!.querySelector("h2")!.textContent).toContain("Stripe key");
    await press(button("Back", modal()!));
    expect(modal()!.querySelector("h2")!.textContent).toBe("Vault");
    await press(button("Delete Stripe key", modal()!));
    await press(button("Delete for good", modal()!));
    expect(writes).toEqual([["DELETE /api/vault/secrets/s1", null]]);
    expect(modal()!.querySelector("h2")!.textContent).toBe("Vault");
    await press(button("Close", modal()!));
    expect(row("vault").textContent).toContain("Nothing");
  });

  it("leaves the company's secrets to who keeps them", async () => {
    await as("connectors", {}, []);
    await press(row("vault").querySelector("button"));
    expect(button("Change Stripe key", modal()!)).toBeNull();
  });
});

describe("voice and notices", () => {
  it("changes the voice in a window, leaving out what the route refuses to who edits", async () => {
    await as("editor");
    await press(row("voice").querySelector("button"));
    await press(modal()!.querySelector('[role=switch][aria-label="Read replies aloud"]') ?? modal()!.querySelector("[role=switch]"));
    expect(last()).toEqual({ speakReplies: true });
    expect(modal()!.querySelector("[data-voice-every-reply]")).toBeNull();
    expect(modal()!.querySelector("[role=radiogroup]")).not.toBeNull();
    await as("editor", {}, []);
    await press(row("voice").querySelector("button"));
    expect(modal()!.querySelector("[role=radiogroup]")).toBeNull();
  });

  it("switches the notices and the call service where they are", async () => {
    await as("manager");
    await press(row("notifications").querySelector("[role=switch]"));
    expect(last()).toEqual({ notifications: false });
    await choose(row("service"), "fish");
    expect(last()).toEqual({ liveOverride: { provider: "fish" } });
    await press(button("Undo", row("service")));
    expect(last()).toEqual({ liveOverride: null });
  });
});

describe("who uses it", () => {
  const people = async () => { await press(row("people").querySelector("button")); return modal()!; };
  const levelOf = (name: string) => modal()!.querySelector<HTMLSelectElement>(`[data-person-access-row="${name}"] select`)!.parentElement!;

  it("asks before it gives someone more, and takes it away at once, with an undo", async () => {
    await as("manager");
    expect(row("people").textContent).toContain("1 person");
    await people();
    await choose(levelOf("Bia"), "chat");
    expect(writes).toEqual([]);
    expect(preview()!.textContent).toContain("Bia");
    await press(button("Cancel", preview()!));
    expect(writes).toEqual([]);
    await choose(levelOf("Bia"), "chat");
    await press(button("Apply", preview()!));
    expect(last()).toEqual({ everyone: "none", people: { [ANA]: "chat", [BIA]: "chat" } });
    await as("manager");
    await choose(levelOf("Ana"), "none");
    expect(preview()).toBeNull();
    expect(last()).toEqual({ everyone: "none", people: {} });
    await press(button("Undo", modal()!));
    expect(last()).toEqual({ everyone: "none", people: { [ANA]: "chat" } });
  });

  it("keeps what someone else took away while the question waited", async () => {
    oneLine = true;
    await as("manager");
    await people();
    await choose(levelOf("Bia"), "chat");
    saved = { ...saved, access: { everyone: "none", people: {} } };
    await press(button("Apply", preview()!));
    expect(last()).toEqual({ everyone: "none", people: { [BIA]: "chat" } });
    await press(button("Close", modal()!));
    const field = row("operators").querySelector("input")!;
    flushSync(() => field.focus());
    type(field, "Bia");
    await settle();
    const option = [...document.querySelectorAll<HTMLElement>("[role=option]")].find((one) => one.textContent!.includes("Bia"))!;
    flushSync(() => { option.dispatchEvent(new MouseEvent("mousedown", { bubbles: true })); option.click(); });
    await settle();
    operators = [];
    await press(button("Apply", preview()!));
    expect(last()).toEqual({ operators: [`person:${BIA}`] });
  });

  it("saves nothing over a list it could not read again", async () => {
    await as("manager");
    await people();
    await choose(levelOf("Bia"), "chat");
    saved = { ...saved, access: { everyone: "none", people: {} } };
    unread = 1;
    await press(button("Apply", preview()!));
    expect(writes).toEqual([]);
    expect(modal()!.querySelector("[role=alert]")!.textContent).toContain("Not reading now.");
  });

  it("asks before opening it to everyone, and says why the server would not", async () => {
    await as("manager");
    await people();
    await choose(modal()!.querySelector("[data-person-access-everyone]")!, "view");
    expect(writes).toEqual([]);
    expect(preview()!.textContent).toContain("Everyone");
    refuse = "Not now.";
    await press(button("Apply", preview()!));
    expect(modal()!.querySelector("[role=alert]")!.textContent).toContain("Not now.");
  });

  it.each(["owner", "editor", "responsible", "personal-owner"] as const)("lets %s read who uses it, with nothing to change", async (who) => {
    await as(who);
    await people();
    expect(modal()!.textContent).toContain("Ana");
    expect(modal()!.textContent).toContain("Can chat");
    expect(modal()!.textContent).not.toContain("Bia");
    expect(modal()!.querySelector("select, input")).toBeNull();
  });

  it("moves it to another group with the server's own preview, its yes and its undo", async () => {
    await as("responsible");
    expect(row("unit").textContent).toContain("Payables");
    await choose(row("unit"), "shop");
    expect(writes).toEqual([["/api/studio/preview", { operations: [{ op: "move_bot", bot: "led", group: "shop" }] }]]);
    expect(preview()!.textContent).toContain("Ledger goes to Workshop.");
    await press(button("Apply", preview()!));
    expect(writes.at(-1)).toEqual(["/api/studio/apply", { operations: [{ op: "move_bot", bot: "led", group: "shop" }], mark: "m" }]);
    await press(button("Undo", row("unit")));
    expect(writes.at(-1)![0]).toBe("/api/studio/changes/c1/undo");
  });

  it("opens it to the groups below by the same way, and says the group to who may not move it", async () => {
    await as("responsible");
    await press(row("unit").querySelector("[role=switch]"));
    expect(last()).toEqual({ operations: [{ op: "move_bot", bot: "led", group: "pay", subgroups: true }] });
    await as("viewer");
    expect(row("unit").textContent).toContain("Payables");
    expect(row("unit").querySelector("select, button")).toBeNull();
  });

  it("asks before a new operator, and takes one off at once, with an undo", async () => {
    oneLine = true;
    await as("responsible");
    const field = row("operators").querySelector("input")!;
    flushSync(() => field.focus());
    type(field, "Bia");
    await settle();
    const option = [...document.querySelectorAll<HTMLElement>("[role=option]")].find((one) => one.textContent!.includes("Bia"))!;
    flushSync(() => { option.dispatchEvent(new MouseEvent("mousedown", { bubbles: true })); option.click(); });
    await settle();
    expect(writes).toEqual([]);
    expect(preview()!.textContent).toContain("Bia");
    await press(button("Apply", preview()!));
    expect(last()).toEqual({ operators: [`person:${ANA}`, `person:${BIA}`] });
    await press(button("Remove Ana from operators", row("operators")));
    expect(preview()).toBeNull();
    expect(last()).toEqual({ operators: [`person:${BIA}`] });
    await press(button("Undo", row("operators")));
    expect(last()).toEqual({ operators: [`person:${ANA}`, `person:${BIA}`] });
  });

  it.each([["personal-owner", true], ["owner", false]] as const)("has no operators for %s with the single line %s", async (who, on) => {
    oneLine = on;
    await as(who);
    expect(row("operators")).toBeNull();
    expect(refused).toEqual([]);
  });
});

describe("from outside in", () => {
  it("shows the key once, asks before changing it, and leaves none of it behind", async () => {
    await as("owner");
    expect(row("bot-api").textContent).toContain("On");
    await press(row("bot-api").querySelector("button"));
    await press(button("New key", modal()!));
    expect(writes).toEqual([]);
    await press(modal()!.querySelector('[data-testid="bot-api-replace"]'));
    expect(modal()!.textContent).toContain("sk-planted-key");
    await press(button("Close", modal()!));
    expect(document.documentElement.outerHTML).not.toContain("sk-planted-key");
    await press(row("bot-api").querySelector("button"));
    expect(modal()!.textContent).not.toContain("sk-planted-key");
  });

  it("tells who only sees the bot whether it answers from outside", async () => {
    await as("viewer");
    expect(row("bot-api").textContent).toContain("On");
    expect(row("bot-api").querySelector("button")).toBeNull();
  });

  it("switches a webhook where it is, with an undo, and lists only this bot's", async () => {
    await as("editor");
    expect(row("webhooks").textContent).toContain("New order");
    expect(row("webhooks").textContent).not.toContain("Not its own");
    await press(row("webhooks").querySelector("[role=switch]"));
    expect(last()).toEqual({ enabled: false });
    await press(button("Undo", row("webhooks")));
    expect(last()).toEqual({ enabled: true });
  });

  it("has the deliveries to read only for who wrote the webhook", async () => {
    await as("editor");
    expect(button("Deliveries of New order", row("webhooks"))).not.toBeNull();
    webhooks = [{ ...webhooks[0], contentHidden: true }];
    await as("responsible");
    expect(row("webhooks").textContent).toContain("New order");
    expect(button("Deliveries of New order", row("webhooks"))).toBeNull();
  });
});

describe("what it did", () => {
  it("shows the three newest things it made, and everything in a window, with what was not shared said so", async () => {
    await as("owner");
    for (const name of ["Price page", "Calculator", "report.csv"]) expect(row("library").textContent).toContain(name);
    expect(row("library").textContent).not.toContain("old.csv");
    expect(row("library").textContent).not.toContain("draft.txt");
    await press(row("library").querySelector("button"));
    expect(modal()!.textContent).toContain("old.csv");
    const draft = [...modal()!.querySelectorAll("li")].find((one) => one.textContent!.includes("draft.txt"))!;
    expect(draft.textContent).toContain("Not shared");
    expect(modal()!.querySelectorAll("[data-all-bots-library-bot]")).toHaveLength(1);
    await choose(modal()!, "");
    expect(modal()!.querySelectorAll("[data-all-bots-library-bot]")).toHaveLength(2);
  });

  it("puts the instructions back after a yes, as a step of the same window", async () => {
    await as("owner");
    expect(row("history").textContent).toContain("Changed the instructions");
    await press(row("history").querySelector("button"));
    await press(button("Undo this change", modal()!));
    expect(writes).toEqual([]);
    expect(document.querySelectorAll("[role=dialog]")).toHaveLength(1);
    await press(button("Restore instructions", modal()!));
    expect(writes).toEqual([["/api/bots/led/history/rollback", { id: "h1", expectedRevision: "r" }]]);
    expect(modal()!.querySelector("h2")!.textContent).toBe("History");
  });

  it("leads to everyone's use only who may see it", async () => {
    await as("manager");
    expect(row("usage").querySelector("button")).toBeNull();
    await as("manager", {}, [...NEEDS, "usage.manage"]);
    await press(row("usage").querySelector("button"));
    expect(dispatched).toContainEqual({ type: "toggleAppSettings", open: true, section: "usage" });
  });
});

describe("what the bot has connected", () => {
  const items = [
    { id: "cards", origin: "minimum", on: true, can: false },
    { id: "web", name: "Web", origin: "own", on: true, can: true },
    { id: "email", name: "Email", origin: "none", on: false, can: true },
    { id: "computer", name: "Computer", origin: "none", on: false, can: false },
  ];
  const rowOf = (id: string) => $(`[data-connection="${id}"]`)!;

  it("shows each one with where it comes from, and a switch only to who may", async () => {
    connections = { items, requests: [] };
    await as("owner");
    expect([rowOf("web").textContent, rowOf("computer").textContent]).toEqual([expect.stringContaining("its own"), expect.stringContaining("Off")]);
    expect([rowOf("web").querySelector('[role="switch"]')?.getAttribute("aria-checked"), rowOf("computer").querySelector('[role="switch"]'), rowOf("cards").querySelector('[role="switch"]')]).toEqual(["true", null, null]);
  });

  it("says under the built-in skills, and only them, that the owner may switch them back on", async () => {
    connections = { items: [...items, { id: "dmzbot-docs", name: "DmzBot docs skill", origin: "none", on: false, can: true }, { id: "social-posts", name: "Social post previews skill", origin: "own", on: true, can: true }], requests: [] };
    await as("owner");
    const said = [...document.querySelectorAll("[data-connection]")].filter((one) => one.textContent!.includes("the bot's owner can switch it back on"));
    expect(said.map((one) => one.getAttribute("data-connection"))).toEqual(["dmzbot-docs", "social-posts"]);
  });

  it("names each connection in the screen's own words, not in the sentence the server says it by", async () => {
    connections = { items: [{ id: "browser", name: "the built-in browser", origin: "none", on: false, can: true }], requests: [{ item: "computer", name: "a computer of its own", origin: "bot", may: true }] };
    await as("owner");
    const said = `${$('[data-connection="browser"]')!.textContent} ${$("[data-connection-request]")!.textContent}`;
    expect(said).not.toContain("the built-in browser");
    expect(said).not.toContain("a computer of its own");
    expect(said).toContain("Computer");
  });

  it("disconnects at once, and connects only after the preview and its yes", async () => {
    connections = { items, requests: [] };
    await as("owner");
    await press(rowOf("web").querySelector<HTMLElement>('[role="switch"]'));
    expect(writes).toEqual([["/api/studio/apply", { operations: [{ op: "disconnect_bot", bot: "led", items: ["web"] }] }]]);
    writes = [];
    await press(rowOf("email").querySelector<HTMLElement>('[role="switch"]'));
    expect(writes).toEqual([["/api/studio/preview", { operations: [{ op: "connect_bot", bot: "led", items: ["email"], opens: true }] }]]);
    writes = [];
    await press(button("Connect", rowOf("email")));
    expect(writes).toEqual([["/api/studio/apply", { operations: [{ op: "connect_bot", bot: "led", items: ["email"], opens: true }], mark: "m" }]]);
  });

  it("answers a request: the yes is shown under its capability, and no says so", async () => {
    connections = { items, requests: [{ item: "email", name: "Email", origin: "bot", reason: "to send it", may: true }, { item: "computer", name: "Computer", origin: "model", model: "new", may: false, who: "trust" }] };
    await as("owner");
    const [asked, held] = [...document.querySelectorAll<HTMLElement>("[data-connection-request]")];
    expect([asked!.textContent, held!.textContent, held!.querySelector("button")]).toEqual([expect.stringContaining("Ledger wrote: “to send it”"), expect.stringContaining("trust permission"), null]);
    await press(button("Connect Email", asked));
    expect(writes).toEqual([["/api/studio/preview", { operations: [{ op: "connect_bot", bot: "led", items: ["email"] }] }]]);
    expect(rowOf("email").querySelector("[data-studio-inline-preview]")).not.toBeNull();
    writes = [];
    await press(button("Refuse Email", asked));
    expect(writes).toEqual([["/api/bots/led/connection-requests/email", { answer: "later" }]]);
    expect($("[data-connection-requests]")!.textContent).toContain("30 days");
  });

  it("says nothing changed when it can't be read, and asks nothing for who only talks to the bot", async () => {
    connections = {};
    await as("owner");
    expect($("[data-load-failed]")!.textContent).toContain("No connection changed");
    await as("chatter");
    expect($("[data-connection-rows]")).toBeNull();
  });
});

/** Drawn for what the bot is right now, and not something to look for by name. */
const OF_THE_MOMENT = ["waiting", "missing", "setup", "package", "wont", "research"];
/** Settings that are there only when something else is. */
const DEPENDS = ["cloud", "live", "cache", "effort", "webhooks", "network", "vault", "logins"];
describe("the search finds what the card draws, for each person", () => {
  it.each(PROFILES.flatMap((who) => ([[true, NEEDS], [false, NEEDS], [true, []]] as const).map(([advanced, holds]) => [who, advanced, holds] as const)))("%s, advanced %s, with %j", async (who, advanced, holds) => {
    may.advanced = advanced;
    await as(who, {}, holds);
    const drawn = rows();
    let found: string[] = [];
    function Ask() { found = settingsFor(useAsker(state.bots[0]!, [])).flatMap(({ target }) => (target.open === "card" ? [target.row!] : [])); return null; }
    const aside = createRoot(document.createElement("div"));
    flushSync(() => aside.render(h(StoreContext.Provider, { value: { state, dispatch: () => {} } as never }, h(Ask))));
    aside.unmount();
    expect(found.filter((row) => !drawn.includes(row) && !DEPENDS.includes(row))).toEqual([]);
    expect(drawn.filter((row) => !found.includes(row) && !OF_THE_MOMENT.includes(row))).toEqual([]);
  });
});

it("offers the capability profile and the exact list of tools to who the matrix says changes them", async () => {
  const changes = (id: string, who: Profile) => CONFIG_MATRIX.find((one) => one.id === id)!.changes!.includes(who);
  for (const who of SETS_UP) {
    await as(who);
    await press($('[data-card-row="capabilities"] button'));
    const modal = $("[data-studio-modal]")!;
    expect(modal.querySelector("[data-capability-profile] select, [data-capability-profile] [role=combobox]") !== null, `access.capability-profile ${who}`).toBe(changes("access.capability-profile", who));
    expect(modal.querySelector('select[aria-label="Tool selection"]') !== null, `access.tool-scope ${who}`).toBe(changes("access.tool-scope", who));
    flushSync(() => root.unmount());
    root = createRoot(container);
  }
});

const rowOf = (id: string) => CONFIG_MATRIX.find((one) => one.id === id)!;

it.each(PROFILES)("offers %s the actions on the bot that the matrix gives them", async (who) => {
  await as(who);
  const menu = $("[data-bot-card] [aria-haspopup=menu]")!;
  flushSync(() => menu.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 })));
  await press(menu);
  const items = [...document.querySelectorAll("[role^=menuitem]")].map((one) => one.textContent!);
  const has = (word: string) => items.some((one) => one.includes(word));
  expect(has("Copy"), "panel.menu sees").toBe(rowOf("panel.menu").sees!.includes(who));
  expect(has("Pin"), "panel.menu changes").toBe(rowOf("panel.menu").changes!.includes(who));
  expect(has("Delete"), "panel.remove").toBe(rowOf("panel.remove").changes!.includes(who));
  // The matrix has no row for it: whoever manages archives, and nobody a person's own DmzBot.
  expect(has("Archive"), "archive").toBe(who === "manager" || who === "responsible");
  expect(has("Hide"), "identity.hide-own").toBe(rowOf("identity.hide-own").changes!.includes(who));
});

it("reads the changes of the instructions only for who the matrix gives them, among who edits", async () => {
  for (const who of ["owner", "manager", "responsible", "editor", "personal-owner"] as const) {
    await as(who);
    vi.mocked(fetch).mockClear();
    await press($('[data-card-row="instructions"] button'));
    const asked = vi.mocked(fetch).mock.calls.some(([path]) => String(path).includes("/history"));
    expect(asked, `soul.changes ${who}`).toBe(rowOf("soul.changes").changes!.includes(who));
    expect(rowOf("soul.file").changes).toEqual(rowOf("soul.changes").changes);
    flushSync(() => root.unmount());
    root = createRoot(container);
  }
});

describe("what the old window proved of this card", () => {
  const save = (id: string) => button("Save", row(id))!;
  const edit = (id: string) => press(row(id).querySelector("button"));
  const enter = async (field: HTMLElement, init: KeyboardEventInit = {}) => {
    flushSync(() => field.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true, ...init })));
    await settle();
  };

  it("saves no blank name, saves a name without its spaces, and lets the title be emptied", async () => {
    await as("editor");
    await edit("name");
    type(row("name").querySelector("input")!, "   ");
    expect(save("name").disabled).toBe(true);
    await enter(row("name").querySelector("input")!);
    expect(writes).toEqual([]);
    type(row("name").querySelector("input")!, "  Nova ");
    await enter(row("name").querySelector("input")!);
    expect(last()).toEqual({ name: "Nova" });
    await edit("title");
    type(row("title").querySelector("input")!, "");
    await press(save("title"));
    expect(last()).toEqual({ title: "" });
  });

  it.each(["name", "title"])("leaves Enter to the input method while the %s is being composed", async (id) => {
    await as("editor");
    await edit(id);
    const field = row(id).querySelector("input")!;
    type(field, "Ni");
    await enter(field, { isComposing: true });
    await enter(field, { keyCode: 229 });
    expect(writes).toEqual([]);
    expect(row(id).querySelector("input")!.value).toBe("Ni");
  });

  it.each(["整理文件。", "整理檔案。"])("moves a long description into the instructions, keeping %s as the description", async (first) => {
    const description = `${first}${"遵守安全要求。".repeat(80)}`;
    await as("owner", { description, soul: "" });
    await edit("instructions");
    await press(button("Move instructions into SOUL.md", modal()!));
    expect(writes.map(([, body]) => body)).toEqual([{ soul: description, description: first }]);
  });

  it("asks the system for permission only when the notices are turned on", async () => {
    const notify = await import("@/lib/notify");
    const permission = vi.spyOn(notify, "requestNotificationPermission").mockResolvedValue("granted");
    try {
      await as("manager");
      await press(row("notifications").querySelector("[role=switch]"));
      expect(last()).toEqual({ notifications: false });
      expect(permission).not.toHaveBeenCalled();
      await as("manager", { notifications: false });
      await press(row("notifications").querySelector("[role=switch]"));
      expect(last()).toEqual({ notifications: true });
      expect(permission).toHaveBeenCalledOnce();
    } finally { permission.mockRestore(); }
  });

  it("writes the reply style, with its undo", async () => {
    await as("editor");
    await choose(row("style"), "conversational");
    expect(last()).toEqual({ replyStyle: "conversational" });
    await press(button("Undo", row("style")));
    expect(last()).toEqual({ replyStyle: "default" });
  });

  it("lets the approval level change during a turn, and says from when", async () => {
    await as("manager", { busy: true, approvalMode: "auto" });
    expect(row("approval").querySelector("select")!.disabled).toBe(false);
    expect(row("approval").textContent).toContain("A change applies from its next step");
    await as("manager", { approvalMode: "auto" });
    expect(row("approval").textContent).not.toContain("A change applies from its next step");
  });

  it.each([["cloud", true], [undefined, true], ["local", false], ["browser", false], ["vm", false], ["off", false]] as const)("offers the hosted desktop's server to a bot kept on %s: %s", async (computer, offered) => {
    await as("manager", { computer, cloudBackend: "box" });
    expect(row("cloud") !== null).toBe(offered);
    if (!offered) return;
    await edit("cloud");
    await press(button("Self-hosted VPS", modal()!));
    expect(last()).toEqual({ cloudBackend: "vps" });
  });
});
