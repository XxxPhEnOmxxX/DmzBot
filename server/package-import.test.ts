import { hasBrowser, hasComputer } from "./connections.ts";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { PackageDocument } from "../shared/package-format.ts";

const FIXTURES = join(import.meta.dirname, "..", "shared", "package-fixtures");
const fixture = (name: string): any => JSON.parse(readFileSync(join(FIXTURES, name), "utf8"));
let home: string;

async function installation(options: { servers?: Record<string, unknown> } = {}) {
  home = mkdtempSync(join(tmpdir(), "dmz-package-import-"));
  vi.resetModules();
  vi.stubEnv("HOME", home);
  vi.stubEnv("USERPROFILE", home);
  const { Store } = await import("./store.ts");
  const { RoutineManager } = await import("./routines.ts");
  const skills = await import("./skills.ts");
  const workspace = await import("./workspace.ts");
  const sections = await import("./general-context.ts");
  const { saveImage } = await import("./attachments.ts");
  const { botAvatarUrlFromStoredPath } = await import("../shared/bot-avatar.ts");
  const importer = await import("./package-import.ts");
  const { parsePackageDocument } = await import("../shared/package-format.ts");
  const store = new Store(() => ({ instanceId: "claude", model: "default-model" }));
  const routines = new RoutineManager({
    file: join(home, "routines.json"),
    botState: (id) => (store.bot(id) && !store.bot(id)!.hidden ? "ready" : "missing"),
    goalState: (groupId, botId) => (store.group(groupId ?? "")?.memberIds.includes(botId) ? "ready" : "missing"),
    createTask: () => null,
    startTurn: async () => {},
  });
  const mcp = { servers: { ...options.servers } as Record<string, unknown> };
  const events: string[] = [];
  const deps = {
    store,
    routines,
    skills: { install: skills.installSkill, setEnabled: skills.setSkillEnabled, installOrg: skills.installOrgSkill },
    memory: { writeIndex: workspace.writeMemoryFile, writeTopic: workspace.writeMemoryTopic },
    mcp: {
      servers: () => mcp.servers,
      persist: (next: Record<string, unknown>) => { mcp.servers = next; },
    },
    images: { save: (bytes: Uint8Array, mime: string) => botAvatarUrlFromStoredPath(saveImage(Buffer.from(bytes), mime).path)! },
    broadcast: (event: { kind: string }) => { events.push(event.kind); },
    defaultSelection: () => ({ instanceId: "claude", model: "default-model" }),
  };
  const snapshot = () => JSON.stringify({ bots: store.bots.map((bot) => bot.id), groups: store.groups.map((group) => group.id),
    routines: routines.listRoutines().map((routine) => routine.id), servers: mcp.servers });
  return { store, routines, skills, workspace, sections, importer, parsePackageDocument, deps, mcp, events, snapshot };
}

afterEach(async () => {
  const { closeMessageDb } = await import("./message-db.ts");
  closeMessageDb();
  vi.unstubAllEnvs();
  rmSync(home, { recursive: true, force: true });
});

describe("importing a whole team", () => {
  it("is no more open than the bot that brings it in", async () => {
    const app = await installation(), source = fixture("full-team.v2.json") as PackageDocument;
    source.package.agents[0]!.limits = { approvalMode: "auto" };
    const maker = app.store.createBot({ name: "Maker" });
    app.store.patchBot(maker.id, { approvalMode: "ask", outbound: { policy: "ask" }, networkAllow: ["example.com"], toolsOff: ["web"] });
    const result = app.importer.importPackageDocument(app.parsePackageDocument(source), { trust: "file", mode: "add" }, { ...app.deps, maker: app.store.bot(maker.id)! });
    if (result.alreadyAdded) throw new Error("unexpected");
    for (const { id } of result.bots) expect(app.store.bot(id)).toMatchObject({ approvalMode: "ask", outbound: { policy: "ask" }, networkAllow: ["example.com"], toolsOff: expect.arrayContaining(["web"]) });
  });

  it("adds every part from a file: persona, picture, rooms, paused routines, skills off, valueless connections, notes; the bots come in with no department, brief or Chief", async () => {
    const app = await installation({ servers: { crm: { type: "http", url: "https://existing.example.com", headers: { Authorization: "Bearer mine" }, enabled: true } } });
    const source = fixture("full-team.v2.json") as PackageDocument;
    source.package.agents[0]!.appearance.avatarId = "estacao-ipe.lupi.neve";
    const document: PackageDocument = app.parsePackageDocument(source);
    const result = app.importer.importPackageDocument(document, { trust: "file", mode: "add" }, app.deps);
    if (result.alreadyAdded) throw new Error("unexpected");
    const byKey = new Map(result.bots.map((bot) => [bot.installedPackage!.agentKey, app.store.bot(bot.id)!]));
    const lead = byKey.get("lead")!;
    const scout = byKey.get("scout")!;
    expect(lead).toMatchObject({
      name: "Morgan", title: "Sales lead", soul: "You coordinate the desk. Keep answers short and cite the price list.\n",
      color: "purple", mascotExpression: "focused",
      composio: false, connectorTools: {}, avatarCrop: "circle", modelSelection: { instanceId: "claude", model: "default-model" },
      playbooks: [expect.objectContaining({ key: "qualify" })],
      installedPackage: { id: "sales-desk", release: "1.3.0", source: "file", agentKey: "lead", suggestedApproval: "auto",
        requiredApps: [expect.objectContaining({ slug: "hubspot" })] },
    });
    expect(lead.avatarId).toBe("estacao-ipe.lupi.neve");
    expect(lead.avatarUrl).toMatch(/^\/api\/attachments\/[\w-]+\.png$/);
    // The file says nothing of limits: the bot asks, and the level its author suggests stays a suggestion.
    expect(lead).toMatchObject({ approvalMode: "ask", autoApprove: false });
    expect([hasBrowser(lead), hasComputer(lead)]).toEqual([false, false]);
    expect(lead.installedPackage?.installId).toMatch(/^[0-9a-f-]{36}$/);
    expect(new Set(result.bots.map((bot) => bot.installedPackage?.installId)).size).toBe(1);
    expect(app.sections.readGeneralContext()).toBeNull();
    expect(result.groups).toEqual([expect.objectContaining({
      name: "Deal desk", bulletin: expect.stringContaining("Cite sources"),
      defaultResponder: { kind: "member", botId: lead.id }, setupCompletedAt: expect.any(Number),
    })]);
    expect(result.groups[0]!.memberIds.sort()).toEqual(result.bots.map((bot) => bot.id).sort());
    expect(result.routines).toEqual([
      expect.objectContaining({ name: "Daily digest", botId: scout.id, enabled: false, nextRunAt: null, continuity: true, timeoutMinutes: 20 }),
      expect.objectContaining({ name: "Weekly pipeline review", target: "room-goal", groupId: result.groups[0]!.id, botId: lead.id, enabled: false }),
    ]);
    expect(app.skills.listSkills(scout.id)).toEqual([
      expect.objectContaining({ name: "pricing-policy", enabled: false, source: "package:sales-desk" }),
      expect.objectContaining({ name: "research-brief", enabled: false }),
    ]);
    expect(result.offeredSkills).toEqual(["objection-handling"]);
    expect(result.connections).toEqual([{ key: "crm", name: "crm-2", label: "CRM" }]);
    expect(app.mcp.servers["crm-2"]).toEqual({ type: "http", url: "https://mcp.example.com/crm", headers: { Authorization: "" }, enabled: false });
    expect(app.mcp.servers.crm).toMatchObject({ headers: { Authorization: "Bearer mine" } });
    expect(lead.mcpServers).toEqual(["crm-2"]);
    // Its package names none; absent would be every one released here.
    expect(byKey.get("writer")!.mcpServers).toEqual([]);
    expect(app.workspace.readMemoryFile(lead.id).text).toContain("short summaries");
    expect(app.workspace.readMemoryTopic(lead.id, "pricing.md")).toContain("49 per seat");
    expect(result.notes).toBe(2);
    expect(result.skipped).toEqual([{ part: "presets[support]", reason: "presets_not_supported_yet" }]);
    expect(app.events.filter((kind) => kind === "bot")).toHaveLength(3);
  });

  it("brings a new install's chrome DmzBot back in chrome from its own export", async () => {
    const app = await installation();
    app.store.seedIfEmpty();
    const { createBotPackageExport } = await import("./package-export.ts");
    const exported = createBotPackageExport({ name: "Mine", groups: [], routines: [], bots: app.store.bots });
    const document: PackageDocument = app.parsePackageDocument(JSON.parse(JSON.stringify(exported)));
    expect(document.package.agents.map((agent) => [agent.name, agent.appearance?.color])).toEqual([["DmzBot", "chrome"]]);
    const result = app.importer.importPackageDocument(document, { trust: "file", mode: "add" }, app.deps);
    if (result.alreadyAdded) throw new Error("unexpected");
    expect(result.bots.map((bot) => app.store.bot(bot.id)?.color)).toEqual(["chrome"]);
  });

  it("keeps a routine's run on startup, still arriving paused", async () => {
    const app = await installation();
    const document: PackageDocument = app.parsePackageDocument(fixture("full-team.v2.json"));
    document.package.routines!.find((routine) => routine.key === "daily-digest")!.runOnStartup = true;
    const result = app.importer.importPackageDocument(document, { trust: "file", mode: "add" }, app.deps);
    if (result.alreadyAdded) throw new Error("unexpected");
    expect(result.routines).toEqual([
      expect.objectContaining({ name: "Daily digest", enabled: false, runOnStartup: true }),
      expect.not.objectContaining({ runOnStartup: true }),
    ]);
  });

  it("turns on Record browser steps for the bots the file asks it for, with no card", async () => {
    const app = await installation();
    const raw = fixture("full-team.v2.json");
    raw.package.agents.find((agent: { key: string }) => agent.key === "scout").recordBrowserSteps = true;
    const document: PackageDocument = app.parsePackageDocument(raw);
    const result = app.importer.importPackageDocument(document, { trust: "file", mode: "add" }, app.deps);
    if (result.alreadyAdded) throw new Error("unexpected");
    const byKey = new Map(result.bots.map((bot) => [bot.installedPackage!.agentKey, app.store.bot(bot.id)!]));
    expect(byKey.get("scout")!.recordBrowserSteps).toBe(true);
    expect(byKey.get("lead")).not.toHaveProperty("recordBrowserSteps");
    expect(() => app.parsePackageDocument({ ...raw, package: { ...raw.package, agents: [{ ...raw.package.agents[0], recordBrowserSteps: "yes" }] } })).toThrow();
  });

  it("imports the same file twice as two independent copies", async () => {
    const app = await installation();
    const document = app.parsePackageDocument(fixture("full-team.v2.json"));
    const first = app.importer.importPackageDocument(document, { trust: "file", mode: "add" }, app.deps);
    const second = app.importer.importPackageDocument(document, { trust: "file", mode: "add" }, app.deps);
    if (first.alreadyAdded || second.alreadyAdded) throw new Error("file imports are never 'already added'");
    expect(second.bots[0]!.name).toBe("Morgan 2");
    expect(second.installId).not.toBe(first.installId);
    expect(second.connections[0]!.name).toBe("crm-2");
  });

  it("leaves nothing behind when the last step fails", async () => {
    const app = await installation();
    const before = app.snapshot();
    const failing = { ...app.deps, broadcast: () => { throw new Error("disk full"); } };
    expect(() => app.importer.importPackageDocument(app.parsePackageDocument(fixture("full-team.v2.json")), { trust: "file", mode: "add" }, failing))
      .toThrow("disk full");
    expect(app.snapshot()).toBe(before);
  });

  it("refuses a library-only package with a pointer to the shelf, creating nothing", async () => {
    const app = await installation();
    const before = app.snapshot();
    expect(() => app.importer.importPackageDocument(app.parsePackageDocument(fixture("library-only.v2.json")), { trust: "file", mode: "add" }, app.deps))
      .toThrow(app.importer.NO_BOTS_MESSAGE);
    expect(app.snapshot()).toBe(before);
  });

  it("brings a run limit the routine store cannot hold into range and says so", async () => {
    const app = await installation();
    const input = fixture("full-team.v2.json");
    input.package.routines[0].timeoutMinutes = 600;
    const result = app.importer.importPackageDocument(app.parsePackageDocument(input), { trust: "file", mode: "add" }, app.deps);
    if (result.alreadyAdded) throw new Error("unexpected");
    expect(result.routines[0]!.timeoutMinutes).toBe(240);
    expect(result.skipped).toContainEqual({ part: "routines[daily-digest].timeoutMinutes", reason: "run_limit_adjusted" });
  });

  it("switches skills on and stamps provenance only for the organization channel, once", async () => {
    const app = await installation();
    const document = app.parsePackageDocument({ ...fixture("full-team.v2.json") }, { trust: "org" });
    document.package.publisher = { organization: "acme", name: "Acme Partners" };
    const org = {
      adminOrigin: "https://admin.example.com", organizationId: "org-1", packageId: "pkg-1", ref: "acme/sales-desk", sha256: "a".repeat(64),
      publisher: { organizationId: "org-acme", slug: "acme", name: "Acme Partners" },
      installId: app.importer.orgInstallId("https://admin.example.com", "org-1", "pkg-1"),
    };
    const result = app.importer.importPackageDocument(document, { trust: "org", mode: "add", org }, app.deps);
    if (result.alreadyAdded) throw new Error("unexpected");
    const scout = result.bots.find((bot) => bot.installedPackage?.agentKey === "scout")!;
    expect(app.skills.listSkills(scout.id)).toEqual([
      expect.objectContaining({ name: "pricing-policy", enabled: true, source: "org:acme/sales-desk@1.3.0" }),
      expect.objectContaining({ name: "research-brief", enabled: true }),
    ]);
    expect(scout.installedPackage).toMatchObject({ source: "org", installId: org.installId, ref: "acme/sales-desk", sha256: org.sha256, publisher: org.publisher });
    expect(result.routines.every((routine) => !routine.enabled)).toBe(true);
    const bots = app.store.bots.length;
    expect(app.importer.importPackageDocument(document, { trust: "org", mode: "add", org }, app.deps)).toEqual({ alreadyAdded: true, installId: org.installId });
    expect(app.store.bots).toHaveLength(bots);
    expect(() => app.importer.importPackageDocument(document, { trust: "org", mode: "add", org: { ...org, installId: "f".repeat(32) } }, app.deps))
      .toThrow("install id");
    expect(() => app.importer.importPackageDocument(document, { trust: "org", mode: "add", org: { ...org, publisher: { ...org.publisher, slug: "other" } } }, app.deps))
      .toThrow("not published by the organization");
  });
});

describe("importing past five bots, and the workspace's ceiling", () => {
  const withBots = async (bots: number, maxBots?: number) => {
    const app = await installation();
    for (let i = 0; i < bots; i++) app.store.createBot({ name: `Bot ${i}` });
    return { ...app, deps: { ...app.deps, ...(maxBots === undefined ? {} : { maxBots }) } };
  };
  const team = (app: { parsePackageDocument: (input: unknown) => PackageDocument }) => app.parsePackageDocument(fixture("full-team.v2.json"));

  it("adds a whole team to a Cloud that already has five or more bots", async () => {
    const app = await withBots(5, 100);
    const result = app.importer.importPackageDocument(team(app), { trust: "file", mode: "add" }, app.deps);
    if (result.alreadyAdded) throw new Error("unexpected");
    expect(result.bots).toHaveLength(3);
    expect(app.store.bots).toHaveLength(8);
  });

  it("adds a template's manifest past five bots", async () => {
    const app = await withBots(19, 100);
    const { parseTeamManifest } = await import("./team-manifest.ts");
    const manifest = parseTeamManifest({ format: "dmzbot.team", version: 2, team: { name: "Desk", members: [{ key: "helper", name: "Helper", appearance: { color: "blue" } }] } });
    app.importer.importTeamManifest(manifest, { mode: "add", cwd: null }, app.deps);
    expect(app.store.bots).toHaveLength(20);
  });

  it("refuses a team past the workspace's ceiling before writing anything, in words that name no plan", async () => {
    const app = await withBots(98, 100);
    const before = app.snapshot();
    expect(() => app.importer.importPackageDocument(team(app), { trust: "file", mode: "add" }, app.deps))
      .toThrow(expect.objectContaining({ code: "too_many_bots", status: 409, message: "This adds 3 bots, and this workspace is limited to 100 bots." }));
    expect(app.snapshot()).toBe(before);
    expect(app.events).toEqual([]);
  });

  it("registers a preset library at the ceiling: it makes no bot", async () => {
    const app = await withBots(5, 5);
    const library = app.parsePackageDocument(fixture("library-only.v2.json"));
    const presets = { register: vi.fn(() => ({ added: [], existing: [], skipped: [] })) };
    expect(() => app.importer.importPackageDocument(library, { trust: "file", mode: "add" }, { ...app.deps, presets: presets as never })).not.toThrow();
    expect(presets.register).toHaveBeenCalledOnce();
  });
});

// 2026-12-27-89, T12: a package's list is third-party data. It never connects anything by itself.
describe("what a package asks to have connected", () => {
  async function add(options: { agreed?: boolean; holds?: boolean; maker?: boolean; needs?: unknown } = {}) {
    const app = await installation(), source = fixture("full-team.v2.json") as any;
    source.package.agents[0].needs = options.needs ?? ["web", "browser", "computer"];
    const missing: Array<[string, readonly string[]]> = [];
    const connect = { who: () => ({ person: "p1", holds: () => options.holds ?? false, edits: true, responds: true }), held: null, floor: undefined, profileOff: () => [] };
    const maker = options.maker ? app.store.createBot({ name: "Maker" }) : undefined;
    const result = app.importer.importPackageDocument(app.parsePackageDocument(source), { trust: "file", mode: "add", ...(options.agreed ? { agreed: true } : {}) },
      { ...app.deps, connect, missing: (bot: string, items: readonly string[]) => void missing.push([bot, items]), ...(maker ? { maker } : {}) });
    if (result.alreadyAdded) throw new Error("unexpected");
    const [first] = result.bots.map(({ id }) => app.store.bot(id)!);
    return { first: first!, missing };
  }

  it("connects nothing without the person's yes, leaves no switch for a later connection to run into, and writes all of it down", async () => {
    const { first, missing } = await add();
    expect(first.connections).toBeUndefined();
    expect([hasBrowser(first), hasComputer(first), first.browser, first.computer]).toEqual([false, false, undefined, undefined]);
    // Connected afterwards, each is the bot's: nothing the import wrote stays in the way.
    const later = { ...first, connections: ["browser", "computer"] as const };
    expect([hasBrowser(later), hasComputer(later)]).toEqual([true, true]);
    expect(missing).toEqual([[first.id, ["web", "browser", "computer"]]]);
  });

  it("connects, of what was agreed to, only what the person may, and writes down the rest", async () => {
    const { first, missing } = await add({ agreed: true });
    expect(first.connections).toEqual(["web", "browser"]);
    // Off is a place, which would close the browser too: the computer stays away for want of its connection.
    expect([first.computer, hasComputer(first), hasBrowser(first)]).toEqual([undefined, false, true]);
    expect(missing).toEqual([[first.id, ["computer"]]]);
  });

  it("connects nothing for a bot that brings a package in, agreed or not", async () => {
    const { first, missing } = await add({ agreed: true, holds: true, maker: true });
    expect(first.connections).toBeUndefined();
    expect(missing).toEqual([[first.id, ["web", "browser", "computer"]]]);
  });
});

// Undoing the line that put connections in effect (connections.ts) must give an imported bot nothing it did not have.
describe("an imported bot under the reading from before connections", () => {
  async function underTheOldReading() {
    vi.doMock("./connections.ts", async () => {
      const actual = await vi.importActual<typeof import("./connections.ts")>("./connections.ts");
      return { ...actual, ...actual.readBy(() => true) };
    });
    return installation();
  }
  afterEach(() => void vi.doUnmock("./connections.ts"));

  it("is written without a browser or a computer when its package asks for nothing", async () => {
    const app = await underTheOldReading();
    const result = app.importer.importPackageDocument(app.parsePackageDocument(fixture("full-team.v2.json")), { trust: "file", mode: "add" }, app.deps);
    if (result.alreadyAdded) throw new Error("unexpected");
    for (const { id } of result.bots) expect(app.store.bot(id)).toMatchObject({ browser: false, computer: "off" });
  });

  it("is written so too when it comes from a team manifest", async () => {
    const app = await underTheOldReading();
    const { parseTeamManifest } = await import("./team-manifest.ts");
    const manifest = parseTeamManifest({ format: "dmzbot.team", version: 2, team: { name: "Desk", members: [{ key: "helper", name: "Helper", appearance: { color: "blue" } }] } });
    app.importer.importTeamManifest(manifest, { mode: "add", cwd: null }, app.deps);
    expect(app.store.bots.length).toBeGreaterThan(0);
    for (const bot of app.store.bots) expect(bot).toMatchObject({ browser: false, computer: "off" });
  });
});

// The person's yes is for the list they read: another list, or a file that changed since, is a 409 and nothing is made.
describe("the yes to what a package asks for", () => {
  async function folder() {
    const app = await installation(), source = fixture("full-team.v2.json") as any;
    source.package.agents[0].needs = ["web"];
    const { addTemplate, needsShown, confirmedOf } = await import("./routes/share.ts");
    const missing: string[][] = [];
    const deps = { ...app.deps, connect: { who: () => ({ person: "p1", holds: () => false, edits: true, responds: true }), held: null, floor: undefined, profileOff: () => [] }, missing: (_bot: string, items: readonly string[]) => void missing.push([...items]) };
    const view = { publicBot: (bot: any) => bot, publicGroup: (group: any) => group, broadcast: () => {} };
    const file = { kind: "package" as const, scope: "team" as const, document: app.parsePackageDocument(source) };
    return { app, file, shown: needsShown(file as never), add: (body: unknown) => addTemplate(file as never, deps, view, undefined, confirmedOf(body)), missing };
  }

  it("shows it bot by bot", async () => {
    const { shown, file } = await folder();
    expect(shown).toEqual([{ agent: "lead", name: file.document.package.agents[0]!.name, needs: ["web"] }]);
  });

  it("connects with the yes to that list", async () => {
    const { app, add, missing } = await folder();
    add({ needs: { lead: ["web"] } });
    expect(app.store.bots.find((bot) => bot.installedPackage?.agentKey === "lead")!.connections).toEqual(["web"]);
    expect(missing).toEqual([]);
  });

  it.each([["another list", { lead: ["web", "browser"] }], ["another bot", { scout: ["web"] }], ["less than what was shown", {}]])("refuses a yes to %s, and makes nothing", async (_name, needs) => {
    const { app, add } = await folder();
    const before = app.snapshot();
    expect(() => add({ needs })).toThrowError(expect.objectContaining({ status: 409 }));
    expect(app.snapshot()).toBe(before);
  });
});
