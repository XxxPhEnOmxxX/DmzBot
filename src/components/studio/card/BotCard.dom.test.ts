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
import { BotCard } from "./BotCard";

const may = vi.hoisted(() => ({ manages: false, advanced: true }));
vi.mock("@/lib/use-permission", async (original) => ({ ...await original<object>(), useCan: () => may.manages, useServerGrants: () => may.manages }));
vi.mock("@/lib/interface-mode", async (original) => ({ ...await original<object>(), useAdvancedMode: () => may.advanced }));

const ME = "p_aaaaaaaaaaaaaaaaaaaaaa", OTHER = "p_bbbbbbbbbbbbbbbbbbbbbb", NODE = nodeId("bot", "led");
const SETS_UP: readonly Profile[] = ["owner", "manager", "responsible", "personal-owner"];
const LEVEL: Partial<Record<Profile, "chat" | "view">> = { chatter: "chat", viewer: "view", connectors: "view", operator: "view" };

let container: HTMLDivElement, root: Root, config: StudioConfig, state: AppState, saved: Record<string, unknown>, writes: [string, unknown][], refused: string[], refuse: string | null, oneLine = false, engine: object = {}, profile: Profile, dispatched: { type: string }[];

function botOf(over: Partial<Bot> = {}): Bot {
  const level = LEVEL[profile] ?? "edit", personal = profile === "personal-owner";
  return {
    id: "led", threadId: "t1", name: "Ledger", title: "Buyer", description: "Compares prices", notifications: true, color: "green", unread: false, messages: [], tasks: [{ threadId: "t1", title: "Main", createdAt: 1 }],
    modelSelection: { instanceId: "claude", model: "opus" }, yourAccess: level, createdBy: profile === "owner" ? ME : OTHER, ...(personal && { defaultBot: { person: ME } }),
    ...(profile === "responsible" && { yourManage: true }), ...(profile === "manager" && { settingsOnly: true }), ...(level === "edit" && { soul: "Compare three suppliers.\nNever pay." }), ...over,
  } as Bot;
}
const VIEW = {
  root: "company", nodes: [{ id: "company", kind: "company", name: "Acme", can: [] }, { id: NODE, kind: "bot", name: "Ledger", can: [] }], places: [{ node: NODE, parent: "company" }], links: [], work: [],
  items: [["mcp", "stock"], ["app", "gmail"], ["memory", "notes.md"]].map(([family, name]) => ({ id: `${family}:${name}`, holder: NODE, family, name, origin: { kind: "own" }, can: [] })),
} as unknown as StudioView;

const settle = async () => { for (let round = 0; round < 4; round++) { for (let turn = 0; turn < 40; turn++) await Promise.resolve(); await vi.advanceTimersByTimeAsync(0); flushSync(() => {}); } };
const draw = async (over: Partial<Bot> = {}) => {
  const bot = botOf(over);
  state = { ...initialState, bots: [bot], instances: [{ instanceId: "claude", driverKind: "claudeAgent", displayName: "Claude", lightModel: "haiku", snapshot: { state: "available" }, capabilities: { agentsMcp: true, ...engine }, models: { default: "opus", options: [{ id: "opus", label: "Opus" }, { id: "haiku", label: "Haiku" }] } }], config: { cacheKeepWarm: { enabled: false }, features: { singleLine: oneLine } } } as unknown as AppState;
  const value = { state, dispatch: (action: { type: string }) => { dispatched.push(action); }, flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} };
  saved = { ...bot };
  flushSync(() => root.render(h(StoreContext.Provider, { value: value as never }, h(OpenNodeContext.Provider, { value: { slot: null, side: undefined, config, bring: () => {} } }, h(BotCard, { node: NODE, view: VIEW, config })))));
  await settle();
};
const as = async (who: Profile, over: Partial<Bot> = {}) => { profile = who; may.manages = who === "manager"; await draw(over); };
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
  setLocale("en");
  may.advanced = true;
  config = createStudioConfig(); writes = []; refused = []; dispatched = []; refuse = null; oneLine = false; engine = {};
  setTeamPeople({ people: [], me: { key: ME, email: "", name: "Lia", role: "member" } as never, admin: false, needsYou: [], perPerson: true });
  vi.stubGlobal("fetch", vi.fn(async (path: string, init?: RequestInit) => {
    const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
    if (/\/(overview|system-prompt|history|soul)(\?|$)/.test(path) && !SETS_UP.includes(profile)) { refused.push(path); return reply(403, { error: "no" }); }
    if (path === "/api/org-library" && !may.manages) { refused.push(path); return reply(403, { error: "no" }); }
    if (path.startsWith("/api/bots?")) return reply(200, { bots: [saved] });
    if (path.endsWith("/overview")) return reply(200, { who: { name: "", title: "", blurb: "", soulLead: "" }, does: [], reaches: [], wont: [], recent: [], setup: [{ id: "folder", label: "Folder", done: false, section: "access" }, { id: "soul", label: "Soul", done: false, section: "soul" }] });
    if (path.endsWith("/system-prompt")) return reply(200, { sections: [], total: 0 });
    if (path.endsWith("/soul")) return reply(200, { soul: saved.soul, revision: "r", bytes: 3, limit: 24_000, file: "/x/SOUL.md", drift: Boolean(saved.soulDrift), fileText: "From the file" });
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
};

describe("who sees what", () => {
  it.each(PROFILES)("draws for %s the rows of the matrix, no empty block, and asks for nothing it is refused", async (who) => {
    await as(who);
    const shown = rows();
    for (const [id, row] of Object.entries(DRAWN)) {
      const { sees } = CONFIG_MATRIX.find((one) => one.id === id)!;
      expect([id, shown.includes(row)]).toEqual([id, sees!.includes(who)]);
    }
    for (const block of document.querySelectorAll("[data-card-block]")) expect(block.querySelector("[data-card-row]"), block.outerHTML.slice(0, 80)).not.toBeNull();
    expect(refused).toEqual([]);
  });

  it.each(PROFILES)("lets %s change only what the route takes from them", async (who) => {
    await as(who);
    for (const [id, row] of Object.entries(DRAWN)) {
      const { changes } = CONFIG_MATRIX.find((one) => one.id === id)!, drawn = $(`[data-card-row="${row}"]`);
      if (!drawn || ["missing", "prompt"].includes(row)) continue;
      expect([id, drawn.querySelector("button, input, textarea, select") !== null]).toEqual([id, changes!.includes(who)]);
    }
  });

  it("adds rows in Advanced and takes none away", async () => {
    may.advanced = false;
    await as("owner");
    const simple = rows();
    may.advanced = true;
    await as("owner", { title: "Buyer." });
    expect(rows().filter((row) => !simple.includes(row)).toSorted()).toEqual(["cache", "prompt"]);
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
    expect(writes.at(-1)![1]).toEqual({ modelSelection: { instanceId: "claude", model: "opus" }, threadId: "t1" });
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
