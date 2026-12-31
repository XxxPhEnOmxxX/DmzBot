// @vitest-environment happy-dom
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";
import type { StudioItem, StudioNode, StudioView } from "../../../../shared/studio";
import type { ManagedSkill } from "../../bot-settings/use-managed-skills";
import { createStudioConfig, OpenNodeContext } from "../open/studio-config";

const fixture = vi.hoisted(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  return { bots: [] as Record<string, unknown>[], may: new Set<string>(), mine: true, library: true, dispatched: [] as unknown[] };
});
const state = () => ({ bots: fixture.bots, config: { features: { skillsLibrary: fixture.library } } });
vi.mock("@/state/store-select", async (original) => ({ ...await original<typeof import("@/state/store-select")>(), useStoreDispatch: () => (action: unknown) => { fixture.dispatched.push(action); }, useStoreSelector: (pick: (from: unknown) => unknown) => pick(state()) }));
vi.mock("@/lib/use-permission", async (original) => ({ ...await original<typeof import("@/lib/use-permission")>(), useCan: (...asked: string[]) => asked.every((one) => fixture.may.has(one)) }));
vi.mock("@/state/team-people", async (original) => ({ ...await original<typeof import("@/state/team-people")>(), useYourBot: () => fixture.mine }));
vi.mock("@/lib/app-links", async (original) => ({ ...await original<typeof import("@/lib/app-links")>(), openExternalLink: vi.fn() }));
import { openExternalLink } from "@/lib/app-links";
import { CONFIG_MATRIX } from "@/testing/bot-config-matrix";
import { SkillsNode } from "./SkillsNode";

const may = [{ op: "set_bot_skill" as const, allowed: true }];
const skill = (name: string, more: Partial<ManagedSkill> = {}): ManagedSkill => ({ name, description: `What ${name} does`, enabled: true, source: "acme/skills", warnings: [], origin: "private", ...more });
const item = (name: string, more: Partial<StudioItem> = {}): StudioItem => ({ id: `bot:led/skill/${name}`, holder: "bot:led", family: "skill", name, meaning: "assigned", origin: { kind: "own" }, can: may, ...more });
/** What the library skill of the fixture was when it was shown. */
const SEEN = { stamp: "Library text", everyBot: false, groups: [], bots: ["led", "b2"] };
const FROM_GROUP = { origin: { kind: "inherited" as const, from: "unit:buy" } }, BLOCKED = { origin: { kind: "blocked" as const, from: "unit:buy" } };

let host: HTMLDivElement, slot: HTMLDivElement, root: Root, items: StudioItem[], unavailable: string[], has: StudioNode["has"], stale: boolean, skills: ManagedSkill[], pool: ManagedSkill[], staged: unknown[];
let library: Record<string, { enabled: boolean; everyBot: boolean; bots: string[]; text: string }>, calls: { method: string; path: string; body?: any }[], refuse: Record<string, string>, reload: ReturnType<typeof vi.fn<() => void>>;

const settle = () => act(async () => { for (let turn = 0; turn < 60; turn += 1) await Promise.resolve(); await new Promise((go) => setTimeout(go, 0)); });
const draw = async () => {
  const view: StudioView = { version: "1", root: "company", places: [], links: [], unavailable, items, nodes: [{ id: "bot:led", kind: "bot", name: "Cotações", can: [], ...(has && { has }) }, { id: "unit:buy", kind: "unit", name: "Compras", can: [] }] };
  await act(async () => root.render(h(OpenNodeContext.Provider, { value: { slot, side: undefined, config: createStudioConfig(), bring: () => {} } }, h(SkillsNode, { bot: "bot:led", view, hold: () => () => {}, stale, reload }))));
  await settle();
};
const row = (name: string) => host.querySelector<HTMLElement>(`[data-studio-item="bot:led/skill/${name}"]`)!;
const toggle = (name: string) => row(name).querySelector<HTMLButtonElement>("[role=switch]");
const named = (name: string, where: ParentNode = document) => [...where.querySelectorAll<HTMLButtonElement>("button")].find((one) => (one.getAttribute("aria-label") ?? one.textContent) === name);
const press = async (what: HTMLElement | null | undefined) => { await act(async () => what!.click()); await settle(); };
const menu = async (name: string) => { await press(named(`Actions for ${name}`, row(name))); return [...document.querySelectorAll<HTMLElement>("[role=menuitem]")].map((one) => one.textContent); };
const choose = async (label: string) => press([...document.querySelectorAll<HTMLElement>("[role=menuitem]")].find((one) => one.textContent === label));
const wrote = () => calls.filter(({ method, path }) => method !== "GET" && path !== "/api/studio/preview").map(({ method, path, body }) => [method, path, ...(body ? [body] : [])]);
const preview = () => host.querySelector("[data-studio-inline-preview]")?.textContent ?? "";

beforeEach(() => {
  setLocale("en");
  fixture.may = new Set(["bots.manage", "server.manage"]); fixture.mine = true; fixture.library = true;
  fixture.bots = [{ id: "led", name: "Cotações", threadId: "t1", createdBy: "p1", tasks: [], messages: [] }, { id: "b2", name: "Two", createdBy: "p1" }, { id: "b3", name: "Three", createdBy: "p1" }, { id: "b4", name: "Other", createdBy: "p2" }];
  fixture.dispatched = []; items = []; skills = []; pool = []; staged = []; unavailable = []; has = undefined; stale = false; calls = []; refuse = {}; reload = vi.fn<() => void>();
  library = { pesquisa: { enabled: true, everyBot: false, bots: ["led", "b2"], text: "Library text" } };
  vi.stubGlobal("confirm", vi.fn(() => true));
  vi.stubGlobal("fetch", vi.fn(async (path: string, init?: RequestInit) => {
    const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
    const method = init?.method ?? "GET", body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ method, path, ...(body ? { body } : {}) });
    if (refuse[`${method} ${path}`]) return reply({ error: refuse[`${method} ${path}`] }, 403);
    if (path === "/api/bots/led/skills" && method === "GET") return reply({ skills, library: pool, assignedSkills: [], staged });
    if (path === "/api/bots/led/skills") return reply({ installed: [], imported: [{ name: "vinda", files: 1, scripts: 0, leftOut: [] }] }, 201);
    if (path === "/api/skills-library") return reply({ skills: Object.entries(library).map(([name, one]) => ({ name, enabled: one.enabled, everyBot: one.everyBot, assignedBots: one.bots.map((id) => ({ id, name: id })) })) });
    const wide = /^\/api\/skills-library\/(.+)$/.exec(path)?.[1];
    if (wide && method === "PATCH" && body.seen) {
      const { stamp, everyBot, groups, bots } = body.seen, now = library[wide]!;
      if (stamp !== now.text || (now.everyBot && !everyBot) || groups.length || now.bots.some((id) => !bots.includes(id))) return reply({ error: "Since", errorKey: "serverError.skill.changedSince" }, 409);
    }
    if (wide && method === "PATCH") { library[wide]!.enabled = body.enabled; for (const one of skills) if (one.name === wide) one.enabled = body.enabled; return reply({ skill: {} }); }
    if (wide) return reply({ text: library[wide]!.text, stamp: library[wide]!.text });
    const restoring = /\/skills\/([a-z0-9-]+)\/restore$/.exec(path)?.[1];
    if (restoring) return reply({ skill: skills.find((one) => one.name === restoring) });
    if (path.endsWith("/all-bots") && method === "POST") return reply({ name: "notas", kept: ["Three"], failed: [] });
    if (path === "/api/studio/apply") return reply({ change: "c1", undoable: true });
    if (path === "/api/studio/preview") return reply({ mark: "m1", confirm: true, lines: ["It goes back"], shown: ["The whole text"], gains: [], losses: [], hidden: false, undoable: true });
    if (path.startsWith("/api/bots/led/skills/") && method === "GET") return reply({ text: "Do this, then that" });
    return reply({ ok: true });
  }));
  host = document.body.appendChild(document.createElement("div")); slot = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); slot.remove(); vi.unstubAllGlobals(); });

describe("the switch of a skill", () => {
  it("leaves the group's out of this bot only", async () => {
    items = [item("setor", FROM_GROUP)]; skills = [skill("setor", { origin: "library", via: "group" })];
    await draw();
    expect(row("setor").textContent).toContain("Inherited from Compras");
    await press(toggle("setor"));
    expect(wrote()).toEqual([["POST", "/api/studio/apply", { operations: [{ op: "set_bot_skill", bot: "led", skill: "setor", blocked: true }] }]]);
  });

  it("shows the text of one brought in before it goes on, and writes nothing until the yes", async () => {
    items = [item("vinda", { state: "off" })]; skills = [skill("vinda", { enabled: false, origin: "imported" })];
    await draw();
    await press(toggle("vinda"));
    expect(preview()).toContain("The whole text");
    expect(wrote()).toEqual([]);
    await press(named("Apply"));
    expect(wrote()).toEqual([["POST", "/api/studio/apply", { operations: [{ op: "set_bot_skill", bot: "led", skill: "vinda", blocked: false }], mark: "m1" }]]);
  });

  it("has none for a skill of the project", async () => {
    items = [item("projeto", { can: [] })]; skills = [skill("projeto", { origin: "project" })];
    await draw();
    expect(row("projeto")).not.toBeNull();
    expect(toggle("projeto")).toBeNull();
    expect(named("Actions for projeto")).toBeUndefined();
  });
});

describe("the switch of a library skill given to this bot", () => {
  beforeEach(() => { items = [item("pesquisa", { can: [] })]; skills = [skill("pesquisa", { origin: "library", via: "assigned" })]; });

  it("says it is every bot's, holds at once, and undone turns it on again", async () => {
    await draw();
    expect(row("pesquisa").textContent).toContain("From the library: the switch changes it for every bot");
    expect(toggle("pesquisa")!.getAttribute("aria-label")).toBe("pesquisa on every bot");
    await press(toggle("pesquisa"));
    expect(wrote()).toEqual([["PATCH", "/api/skills-library/pesquisa", { enabled: false }]]);
    expect(row("pesquisa").textContent).toContain("Off for every bot: pesquisa");
    await press(named("Undo", row("pesquisa")));
    expect(wrote().at(-1)).toEqual(["PATCH", "/api/skills-library/pesquisa", { enabled: true, seen: SEEN }]);
  });

  it("is not undone once more bots have it, or its text changed: that is no longer what was turned off", async () => {
    for (const change of [{ bots: ["led", "b2", "b3"] }, { text: "Another text" }, { everyBot: true }]) {
      library.pesquisa = { enabled: true, everyBot: false, bots: ["led", "b2"], text: "Library text" }; skills[0]!.enabled = true;
      await draw();
      await press(toggle("pesquisa"));
      Object.assign(library.pesquisa, change);
      calls = [];
      await press(named("Undo", row("pesquisa")));
      expect(library.pesquisa!.enabled, JSON.stringify(change)).toBe(false);
      expect(wrote()).toEqual([["PATCH", "/api/skills-library/pesquisa", { enabled: true, seen: SEEN }]]);
      expect(row("pesquisa").textContent).toContain("Someone changed this after you");
      await act(async () => root.unmount()); root = createRoot(host);
    }
  });

  it("tells how many bots get it, with its text, before it goes on", async () => {
    skills[0]!.enabled = false; library.pesquisa!.enabled = false; items = [item("pesquisa", { can: [], state: "off" })];
    await draw();
    await press(toggle("pesquisa"));
    expect(preview()).toContain("2 bots get it");
    expect(preview()).toContain("Library text");
    expect(wrote()).toEqual([]);
    await press(named("Apply"));
    expect(wrote()).toEqual([["PATCH", "/api/skills-library/pesquisa", { enabled: true, seen: SEEN }]]);
  });

  it("brings the question into sight again once its text is in: Apply is under it", async () => {
    skills[0]!.enabled = false; library.pesquisa!.enabled = false; items = [item("pesquisa", { can: [], state: "off" })];
    const seen: string[] = [], before = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = function (this: Element) { seen.push(this.textContent ?? ""); };
    try { await draw(); await press(toggle("pesquisa")); } finally { Element.prototype.scrollIntoView = before; }
    expect(seen.at(-1)).toContain("Library text");
  });

  it("asks again when what was shown is no longer so", async () => {
    skills[0]!.enabled = false; library.pesquisa!.enabled = false; items = [item("pesquisa", { can: [], state: "off" })];
    await draw();
    await press(toggle("pesquisa"));
    library.pesquisa!.bots = ["led", "b2", "b3"];
    await press(named("Apply"));
    expect(library.pesquisa!.enabled).toBe(false);
    expect(preview()).toContain("3 bots get it");
    expect(preview()).toContain("This changed meanwhile");
  });

  it("is only for who manages the server; the others read why", async () => {
    fixture.may = new Set(["bots.manage"]);
    await draw();
    expect(toggle("pesquisa")).toBeNull();
    expect(row("pesquisa").textContent).toContain("Only who manages the server can do this");
  });

  it("says on the item why it was refused", async () => {
    refuse["PATCH /api/skills-library/pesquisa"] = "Not today";
    await draw();
    await press(toggle("pesquisa"));
    expect(row("pesquisa").querySelector("[role=alert]")?.textContent).toContain("Not today");
  });
});

it("turns a library skill the group passes on back on for every bot, not for this one, when the library has it off", async () => {
  items = [item("pesquisa", { ...FROM_GROUP, state: "off" })]; skills = [skill("pesquisa", { origin: "library", via: "group", enabled: false })]; library.pesquisa!.enabled = false;
  await draw();
  await press(toggle("pesquisa"));
  expect(preview()).toContain("2 bots get it");
  expect(calls.some(({ path }) => path === "/api/studio/preview")).toBe(false);
});

describe("the menu of a skill", () => {
  it("puts one on all the person's bots only after telling how many", async () => {
    items = [item("notas")]; skills = [skill("notas", { canUseOnAllBots: true })];
    await draw();
    expect(await menu("notas")).toEqual(["Use on all bots", "Remove from this bot"]);
    await choose("Use on all bots");
    expect(preview()).toContain("2 other bots of yours get it");
    expect(wrote()).toEqual([]);
    await press(named("Apply"));
    expect(wrote()).toEqual([["POST", "/api/bots/led/skills/notas/all-bots"]]);
    expect(row("notas").textContent).toContain("Three");
  });

  it("does not offer it where the server does not", async () => {
    items = [item("notas")]; skills = [skill("notas")];
    await draw();
    expect(await menu("notas")).toEqual(["Remove from this bot"]);
  });

  it("removes from this bot after asking, and not at a no", async () => {
    items = [item("notas")]; skills = [skill("notas")];
    vi.mocked(confirm).mockReturnValueOnce(false);
    await draw();
    await menu("notas"); await choose("Remove from this bot");
    expect(wrote()).toEqual([]);
    await menu("notas"); await choose("Remove from this bot");
    expect(wrote()).toEqual([["DELETE", "/api/bots/led/skills/notas"]]);
    expect(reload).toHaveBeenCalled();
  });

  it("removes one brought in from every bot only for who manages every bot", async () => {
    items = [item("vinda")]; skills = [skill("vinda", { origin: "imported" })];
    await draw();
    expect(await menu("vinda")).toEqual(["Remove from this bot", "Remove from every bot"]);
    await choose("Remove from every bot");
    expect(wrote()).toEqual([["DELETE", "/api/bots/led/skills/vinda?scope=all-bots"]]);
    await act(async () => root.unmount()); root = createRoot(host);
    fixture.may = new Set();
    await draw();
    expect(await menu("vinda")).toEqual(["Remove from this bot"]);
  });

  it("removes one on all the person's bots from all of them, and only that person", async () => {
    items = [item("minha")]; skills = [skill("minha", { allBots: true })];
    await draw();
    expect(await menu("minha")).toEqual(["Remove from all your bots"]);
    await choose("Remove from all your bots");
    expect(wrote()).toEqual([["DELETE", "/api/bots/led/skills/minha/all-bots"]]);
    await act(async () => root.unmount()); root = createRoot(host);
    fixture.mine = false;
    await draw();
    expect(named("Actions for minha")).toBeUndefined();
  });

  it("turns the group's off for every bot apart from the switch, for who manages the server", async () => {
    items = [item("pesquisa", FROM_GROUP)]; skills = [skill("pesquisa", { origin: "library", via: "group" })];
    await draw();
    expect(await menu("pesquisa")).toEqual(["Turn off for every bot"]);
    await choose("Turn off for every bot");
    expect(wrote()).toEqual([["PATCH", "/api/skills-library/pesquisa", { enabled: false }]]);
  });

  it("is not there for one who may do none of it, nor for a skill this bot refused", async () => {
    items = [item("pesquisa", FROM_GROUP)]; skills = [skill("pesquisa", { origin: "library", via: "group" })];
    fixture.may = new Set(["bots.manage"]);
    await draw();
    expect(named("Actions for pesquisa")).toBeUndefined();
    await act(async () => root.unmount()); root = createRoot(host);
    fixture.may = new Set(["bots.manage", "server.manage"]);
    items = [item("pesquisa", BLOCKED)]; skills = []; pool = [skill("pesquisa")];
    await draw();
    expect(toggle("pesquisa")).not.toBeNull();
    expect(named("Actions for pesquisa")).toBeUndefined();
  });
});

describe("reading a skill", () => {
  it("shows its text, where it came from and what the scan said", async () => {
    items = [item("vinda")]; skills = [skill("vinda", { origin: "imported", warnings: ["Runs a download"], sourceGone: true })];
    await draw();
    await press(named("vinda", row("vinda")));
    expect(slot.textContent).toContain("Do this, then that");
    expect(slot.textContent).toContain("acme/skills");
    expect(slot.textContent).toContain("Runs a download");
    expect(slot.textContent).toContain("source folder no longer exists");
  });

  it("turns on from the card by the same question as the switch", async () => {
    items = [item("vinda", { state: "off" })]; skills = [skill("vinda", { origin: "imported", enabled: false })];
    await draw();
    await press(named("vinda", row("vinda")));
    await press(named("Turn on…", slot));
    expect(slot.querySelector("[data-studio-reading]")).toBeNull();
    expect(preview()).toContain("The whole text");
    expect(wrote()).toEqual([]);
  });

  it("does not open what the bot refused for who may not read the library", async () => {
    items = [item("pesquisa", BLOCKED)]; pool = [skill("pesquisa")];
    fixture.may = new Set();
    await draw();
    expect(named("pesquisa", row("pesquisa"))).toBeUndefined();
    expect(toggle("pesquisa")!.getAttribute("aria-checked")).toBe("false");
  });
});

it("does not tell what did not load as none, and offers no switch it is not sure of", async () => {
  items = [item("notas")]; refuse["GET /api/bots/led/skills"] = "No";
  await draw();
  expect(row("notas")).not.toBeNull();
  expect(toggle("notas")).toBeNull();
  expect(host.textContent).toContain("Didn't load");
  delete refuse["GET /api/bots/led/skills"]; skills = [skill("notas")];
  await press(named("Try again", host));
  expect(toggle("notas")).not.toBeNull();
});

it("says it is loading before its items came, offers another try when they could not be read, and none where there is none", async () => {
  has = { skill: ["notas"] };
  await draw();
  expect(host.querySelector("[data-studio-waiting]")?.textContent).toBe("Loading…");
  expect(host.textContent).not.toContain("This bot has no skills yet");
  stale = true;
  await draw();
  await press(named("Try again", host));
  expect(reload).toHaveBeenCalledTimes(1);
  has = { mcp: ["estoque"] };
  await draw();
  expect(host.textContent).toContain("This bot has no skills yet");
});

it("tells what waits for an answer in the chat", async () => {
  staged = [{ id: "s1", name: "nova", gist: "" }];
  await draw();
  expect(host.textContent).toContain("1 proposal");
});

it("brings one in by its address, and says it comes turned off", async () => {
  fixture.library = false;
  await draw();
  await press(named("Add a skill…"));
  const modal = document.querySelector("[data-studio-modal]")!, field = modal.querySelector("input")!;
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(field, "acme/skills"); field.dispatchEvent(new Event("input", { bubbles: true })); });
  await press(named("Import", modal));
  expect(wrote()).toEqual([["POST", "/api/bots/led/skills", { source: "acme/skills" }]]);
  expect(modal.textContent).toContain("comes turned off");
  expect(reload).toHaveBeenCalled();
});

it("offers the organization's skills where one is added, and reads the list again after", async () => {
  const served = globalThis.fetch;
  let added = false;
  vi.stubGlobal("fetch", vi.fn(async (path: string, init?: RequestInit) => {
    if (!path.startsWith("/api/org-library/skills")) return served(path, init);
    added ||= init?.method === "POST";
    return new Response(JSON.stringify({ organization: { name: "Acme" }, skills: [{ installId: "i1", name: "triage", description: "Sorts", packageName: "Kit", release: "1.0.0", publisher: "Acme", added }] }), { status: 200, headers: { "content-type": "application/json" } });
  }));
  await draw();
  await press(named("Add a skill…"));
  const modal = document.querySelector("[data-studio-modal]")!;
  await press(named("Add triage to this bot", modal));
  expect(added).toBe(true);
  expect(reload).toHaveBeenCalled();
});

it("goes to the library to look for one, as the panel does, where there is a library", async () => {
  await draw();
  await press(named("Add a skill…"));
  await press(named("Browse skills", document.querySelector("[data-studio-modal]")!));
  expect(fixture.dispatched).toContainEqual({ type: "toggleAppSettings", open: true, section: "skills" });
});

it("goes to the public site to look for one where there is no library", async () => {
  fixture.library = false;
  await draw();
  await press(named("Add a skill…"));
  await press(named("Browse skills", document.querySelector("[data-studio-modal]")!));
  expect(openExternalLink).toHaveBeenCalledWith("https://skills.sh");
  expect(fixture.dispatched).toEqual([]);
});

describe("a skill that stopped being used", () => {
  const JAN = Date.UTC(2026, 0, 12, 12);
  const archived = (name: string, more: Partial<ManagedSkill> = {}) => skill(name, { curation: { state: "archived", since: JAN, workDays: 30 }, ...more });
  const order = () => [...host.querySelectorAll<HTMLElement>("[data-studio-item]")].map((one) => one.dataset.studioItem!.split("/").at(-1));

  it("says since when, and archived ones come last, whether switched on or off", async () => {
    items = [item("alfa"), item("beta"), item("gama"), item("zeta")];
    skills = [archived("alfa"), skill("beta", { curation: { state: "idle", since: JAN, workDays: 17 } }), archived("gama", { enabled: false }), skill("zeta")];
    await draw();
    expect(order()).toEqual(["beta", "zeta", "alfa", "gama"]);
    expect(row("beta").textContent).toContain("Unused for 17 working days");
    expect(row("alfa").textContent).toContain("Archived on January 12, unused for 30 working days. Restore it for the bot to use it again");
    expect(row("gama").textContent).toContain("Archived on January 12, unused for 30 working days, and switched off. Restoring does not switch it on");
    expect(row("zeta").textContent).not.toMatch(/Unused|Archived/);
    setLocale("pt-br"); await draw();
    expect(row("alfa").textContent).toContain("Arquivada em 12 de janeiro, sem uso em 30 dias de trabalho. Restaure para o bot voltar a usar");
  });

  it("is restored from its menu, only the archived one, and the list is read again", async () => {
    items = [item("alfa"), item("beta")]; skills = [archived("alfa"), skill("beta", { curation: { state: "idle", since: JAN, workDays: 17 } })];
    await draw();
    expect(await menu("beta")).not.toContain("Restore");
    expect(await menu("alfa")).toContain("Restore");
    delete skills[0]!.curation;
    await choose("Restore");
    expect(wrote()).toEqual([["POST", "/api/bots/led/skills/alfa/restore"]]);
    expect(row("alfa").textContent).toContain("alfa is back in use");
    expect(order()).toEqual(["alfa", "beta"]);
    expect(reload).toHaveBeenCalled();
  });

  it("says that one restored while switched off stays off", async () => {
    items = [item("alfa")]; skills = [archived("alfa", { enabled: false })];
    await draw();
    await menu("alfa"); delete skills[0]!.curation; await choose("Restore");
    expect(row("alfa").textContent).toContain("alfa is out of the archive and still off.");
    expect(row("alfa").textContent).not.toContain("is back in use");
  });

  it("offers no restoring to who cannot switch it", async () => {
    items = [item("alfa", { can: [{ op: "set_bot_skill", allowed: false, reason: "bots.manage" }] })]; skills = [archived("alfa")];
    await draw();
    expect(await menu("alfa")).not.toContain("Restore");
  });

  it("keeps the line as it was and says why when restoring is refused", async () => {
    items = [item("alfa")]; skills = [archived("alfa")]; refuse = { "POST /api/bots/led/skills/alfa/restore": "Not allowed here" };
    await draw();
    await menu("alfa"); await choose("Restore");
    expect(row("alfa").textContent).toContain("Not allowed here");
    expect(row("alfa").textContent).toContain("Archived on January 12");
  });
});

it("removes from every bot and turns a library skill off for all only for who the matrix and its permission say", async () => {
  const row_ = (id: string) => CONFIG_MATRIX.find((one) => one.id === id)!;
  expect([row_("skills.library-switch").needs, row_("skills.organization").needs]).toEqual(["server.manage", "server.manage"]);
  for (const who of row_("skills.remove").changes!) {
    for (const manages of [false, true]) {
      await act(async () => root.unmount()); root = createRoot(host);
      fixture.may = new Set([...(who === "manager" ? ["bots.manage"] : []), ...(manages ? ["server.manage"] : [])]);
      items = [item("vinda"), item("pesquisa")]; skills = [skill("vinda", { origin: "imported" }), skill("pesquisa", { origin: "library" })];
      await draw();
      expect((await menu("vinda")).includes("Remove from every bot"), `skills.remove-every-bot ${who}`).toBe(row_("skills.remove-every-bot").changes!.includes(who));
      await act(async () => root.unmount()); root = createRoot(host);
      await draw();
      // Without the permission there may be nothing left to offer, and then no menu at all.
      const offered = named("Actions for pesquisa", row("pesquisa")) ? await menu("pesquisa") : [];
      expect(offered.includes("Turn off for every bot"), `skills.library-switch ${who} ${manages}`).toBe(manages);
    }
  }
});
