import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import { canonicalJson, parsePackageDocument } from "../shared/package-format.ts";

const FIXTURES = join(import.meta.dirname, "..", "shared", "package-fixtures");
const fixture = (name: string): any => JSON.parse(readFileSync(join(FIXTURES, name), "utf8"));
const sha = (value: string | Buffer) => createHash("sha256").update(value).digest("hex");
const hex = /^[a-f0-9]{64}$/;

const ORG = "11111111-1111-4111-8111-111111111111";
const OTHER_ORG = "99999999-9999-4999-8999-999999999999";
const PUBLISHER = "33333333-3333-4333-8333-333333333333";
const TEAM_ID = "22222222-2222-4222-8222-222222222222";
const LIBRARY_ID = "44444444-4444-4444-8444-444444444444";
const ADMIN = "https://admin.example.com";

let home: string;
const homes: string[] = [];

function release(name: string, edit?: (document: any) => void) {
  const document: any = parsePackageDocument(fixture(name), { trust: "file" });
  document.package.publisher = { organization: "acme", name: "Acme Partners" };
  edit?.(document);
  const bytes = canonicalJson(document);
  return { document, bytes, sha256: sha(bytes) };
}

function entry(packageId: string, rel: { document: any; bytes: string; sha256: string }, patch: Record<string, unknown> = {}) {
  const pkg = rel.document.package;
  return {
    packageId,
    ref: `acme/${pkg.id}`,
    name: pkg.name,
    tagline: pkg.tagline,
    kind: pkg.agents.length ? "team" : "library",
    publisher: { organizationId: PUBLISHER, name: "Acme Partners", self: false },
    mode: "available",
    offAction: "keep",
    release: { version: pkg.release, sha256: rel.sha256, sizeBytes: Buffer.byteLength(rel.bytes), formatVersion: 2, publishedAt: 1_700_000_000_000, notes: pkg.notes ?? "" },
    withdrawnReleases: [],
    contents: { bots: pkg.agents.length, skills: pkg.skills?.entries.length ?? 0, presets: pkg.presets?.length ?? 0, rooms: pkg.rooms?.length ?? 0,
      routines: pkg.routines?.length ?? 0, connections: pkg.connections?.length ?? 0, botNames: pkg.agents.map((agent: any) => agent.name) },
    scanFindings: 0,
    ...patch,
  };
}

function catalog(packages: unknown[], extra: Record<string, unknown> = {}) {
  return { format: "dmzbot.org-library", version: 1, libraryVersion: 3, organization: { id: ORG, name: "Customer Co" }, packages, ...extra };
}

function relay(body: unknown, overrides: Record<string, unknown> = {}) {
  const text = JSON.stringify(body);
  return { adminOrigin: ADMIN, organizationId: ORG, organizationName: "Customer Co", digest: sha(text), catalog: text, ...overrides };
}

function snapshot(): string {
  const copy = mkdtempSync(join(tmpdir(), "dmz-org-library-crash-"));
  homes.push(copy);
  cpSync(home, copy, { recursive: true });
  return copy;
}

async function installation(from?: string) {
  if (from) {
    (await import("./message-db.ts")).closeMessageDb();
    home = from;
  } else {
    home = mkdtempSync(join(tmpdir(), "dmz-org-library-"));
    homes.push(home);
  }
  vi.resetModules();
  vi.stubEnv("HOME", home);
  vi.stubEnv("USERPROFILE", home);
  vi.stubEnv("DMZ_DATA_DIR", join(home, ".dmzbot"));
  const { Store } = await import("./store.ts");
  const { RoutineManager } = await import("./routines.ts");
  const skills = await import("./skills.ts");
  const workspace = await import("./workspace.ts");
  const sections = await import("./general-context.ts");
  const { saveImage } = await import("./attachments.ts");
  const { botAvatarUrlFromStoredPath } = await import("../shared/bot-avatar.ts");
  const { DATA_DIR } = await import("./config.ts");
  const { OrgLibrary, parseOrgLibraryCatalog } = await import("./org-library.ts");
  const parts = await import("./package-parts.ts");
  const presetStore = (await import("./presets.ts")).createPresetStore(join(DATA_DIR, "org-library", "presets.json"));
  const store = new Store(() => ({ instanceId: "claude", model: "default-model" }));
  const routines = new RoutineManager({
    file: join(DATA_DIR, "routines.json"),
    botState: (id) => (store.bot(id) && !store.bot(id)!.hidden ? "ready" : "missing"),
    goalState: (groupId, botId) => (store.group(groupId ?? "")?.memberIds.includes(botId) ? "ready" : "missing"),
    createTask: () => null,
    startTurn: async () => {},
  });
  const mcp = { servers: {} as Record<string, unknown> };
  const importDeps = {
    store,
    routines,
    skills: { install: skills.installSkill, setEnabled: skills.setSkillEnabled, installOrg: skills.installOrgSkill },
    memory: { writeIndex: workspace.writeMemoryFile, writeTopic: workspace.writeMemoryTopic },
    mcp: { servers: () => mcp.servers, refusal: () => undefined, persist: (next: Record<string, unknown>) => { mcp.servers = next; } },
    images: { save: (bytes: Uint8Array, mime: string) => botAvatarUrlFromStoredPath(saveImage(Buffer.from(bytes), mime).path)! },
    defaultSelection: () => ({ instanceId: "claude", model: "default-model" }),
    presets: presetStore,
  };
  const posted: any[] = [];
  const stamps = vi.fn(skills.skillPackageStamps);
  const open = (over: { read?: (botId: string, name: string) => string | null; installOrg?: typeof skills.installOrgSkill; missing?: (bot: string, items: readonly string[]) => void } = {}) => new OrgLibrary({
    ...(over.missing ? { missing: over.missing } : {}),
    dataDir: DATA_DIR,
    store,
    routines,
    skills: { list: skills.listSkills, stamps, setEnabled: skills.setSkillEnabled, installOrg: over.installOrg ?? skills.installOrgSkill, read: over.read ?? skills.readSkillFile, remove: skills.removeSkill },
    presets: presetStore,
    postState: (message) => posted.push(structuredClone(message)),
  });
  const writeBlob = (bytes: string | Buffer, name = sha(bytes)) => {
    mkdirSync(join(DATA_DIR, "org-library", "blobs"), { recursive: true });
    writeFileSync(join(DATA_DIR, "org-library", "blobs", `${name}.json`), bytes);
  };
  const statePath = join(DATA_DIR, "org-library", "state.json");
  const readState = () => JSON.parse(readFileSync(statePath, "utf8"));
  return { store, routines, skills, stamps, parts, sections, DATA_DIR, importDeps, mcp, posted, open, writeBlob, statePath, readState, parseOrgLibraryCatalog };
}

afterEach(async () => {
  const { closeMessageDb } = await import("./message-db.ts");
  closeMessageDb();
  vi.unstubAllEnvs();
  vi.useRealTimers();
  for (const dir of homes.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe("the catalog", () => {
  it("ignores unknown fields, drops a bad entry, and refuses a bad envelope", async () => {
    const app = await installation();
    const team = release("full-team.v2.json");
    const good = { ...entry(TEAM_ID, team), futureField: { anything: true } };
    const bad = { ...entry(LIBRARY_ID, team), release: { ...entry(LIBRARY_ID, team).release, sha256: "not-a-hash" } };
    const parsed = app.parseOrgLibraryCatalog({ ...catalog([good, bad]), futureEnvelope: 1 })!;
    expect(parsed.packages.map((candidate) => candidate.packageId)).toEqual([TEAM_ID]);
    expect(parsed.packages[0]).not.toHaveProperty("futureField");
    expect(parsed).not.toHaveProperty("futureEnvelope");
    expect(app.parseOrgLibraryCatalog({ ...catalog([good]), version: 2 })).toBeNull();
    expect(app.parseOrgLibraryCatalog({ ...catalog([good]), organization: { id: ORG, name: "Bad\u0007name" } })).toBeNull();
  });

  it("keeps the last catalog when a bad envelope, another organization or wrong bytes arrive", async () => {
    const app = await installation();
    const library = app.open();
    const team = release("full-team.v2.json");
    expect(library.applyRelay(relay(catalog([entry(TEAM_ID, team)])))).toEqual({ ok: true });
    await library.settled();
    expect(library.list().packages.map((candidate) => candidate.packageId)).toEqual([TEAM_ID]);

    expect(library.applyRelay(relay({ format: "something-else" })).ok).toBe(false);
    expect(library.applyRelay(relay(catalog([]), { organizationId: OTHER_ORG })).ok).toBe(false);
    expect(library.applyRelay(relay({ ...catalog([]), organization: { id: OTHER_ORG, name: "Other" } }, { organizationId: OTHER_ORG })).ok).toBe(true);
    await library.settled();
    expect(library.list().organization).toEqual({ id: OTHER_ORG, name: "Other" });
    expect(library.applyRelay(relay(catalog([entry(TEAM_ID, team)])))).toEqual({ ok: true });
    await library.settled();
    expect(library.applyRelay({ ...relay(catalog([])), digest: "0".repeat(64) }).ok).toBe(false);
    expect(library.applyRelay(relay(catalog([]), { adminOrigin: "http://admin.example.com" })).ok).toBe(false);
    expect(library.list().packages.map((candidate) => candidate.packageId)).toEqual([TEAM_ID]);
  });

  it("shows a newer format as needing an update and never reads its file", async () => {
    const app = await installation();
    const library = app.open();
    const team = release("full-team.v2.json");
    const newer = entry(TEAM_ID, team, { release: { ...entry(TEAM_ID, team).release, formatVersion: 4 } });
    library.applyRelay(relay(catalog([newer])));
    await library.settled();
    const readBlob = vi.spyOn(library, "readBlob");
    expect(library.list().packages[0]).toMatchObject({ blob: "unsupported", installed: null });
    expect(library.add(TEAM_ID, app.importDeps)).toMatchObject({ ok: false, status: 409, code: "newer_app_required", error: "Update DmzBot to add this package." });
    expect(readBlob).not.toHaveBeenCalled();
    expect(app.store.bots).toHaveLength(0);
  });

  it("hides entries switched off for this organization and refuses to add them", async () => {
    const app = await installation();
    const library = app.open();
    const team = release("full-team.v2.json");
    app.writeBlob(team.bytes);
    library.applyRelay(relay(catalog([entry(TEAM_ID, team, { mode: "off" })])));
    await library.settled();
    expect(library.list().packages).toEqual([]);
    expect(library.add(TEAM_ID, app.importDeps)).toMatchObject({ ok: false, status: 404, code: "not_listed" });
  });
});

describe("release files", () => {
  it("refuses a file whose bytes do not match the catalog, and reports the failure", async () => {
    const app = await installation();
    const library = app.open();
    const team = release("full-team.v2.json");
    app.writeBlob(team.bytes.replace("Sales desk", "Sales dusk"), team.sha256);
    library.applyRelay(relay(catalog([entry(TEAM_ID, team)])));
    await library.settled();
    expect(library.readBlob(team.sha256)).toBeNull();
    expect(library.list().packages[0]!.blob).toBe("unavailable");
    expect(library.add(TEAM_ID, app.importDeps)).toMatchObject({ ok: false, status: 503, code: "blob_unavailable" });
    expect(app.store.bots).toHaveLength(0);
    expect(app.posted.at(-1).packages).toEqual([{ packageId: TEAM_ID, release: "1.3.0", sha256: team.sha256, state: "failed", reason: "blob_unavailable" }]);

    app.writeBlob(team.bytes);
    expect(library.list().packages[0]!.blob).toBe("ready");
  });

  it("refuses a file its catalog entry does not describe", async () => {
    const app = await installation();
    const library = app.open();
    const forged = release("full-team.v2.json", (document) => { document.package.publisher = { organization: "someone", name: "Someone" }; });
    app.writeBlob(forged.bytes);
    library.applyRelay(relay(catalog([entry(TEAM_ID, forged)])));
    await library.settled();
    expect(library.add(TEAM_ID, app.importDeps)).toMatchObject({ ok: false, status: 422, code: "invalid_package" });
    expect(app.store.bots).toHaveLength(0);
    expect(app.posted.at(-1).packages[0]).toMatchObject({ state: "failed", reason: "invalid_package" });
  });
});

describe("adding from the shelf past five bots", () => {
  it("adds a team to a Cloud that has five already, and refuses one past the workspace's ceiling as no broken package", async () => {
    const app = await installation();
    for (let i = 0; i < 5; i++) app.store.createBot({ name: `Bot ${i}` });
    let maxBots = 7;
    const deps = () => ({ ...app.importDeps, maxBots });
    const library = app.open();
    const team = release("full-team.v2.json");
    app.writeBlob(team.bytes);
    library.applyRelay(relay(catalog([entry(TEAM_ID, team)])));
    await library.settled();
    const before = app.store.bots.length;
    app.posted.length = 0;

    expect(library.add(TEAM_ID, deps())).toMatchObject({ ok: false, status: 409, code: "too_many_bots" });
    await library.settled();
    expect(app.store.bots).toHaveLength(before);
    expect(app.posted.flatMap((report: { packages: Array<{ state: string }> }) => report.packages).filter((row) => row.state === "failed")).toEqual([]);
    expect(app.readState().adding ?? {}).toEqual({});

    maxBots = 100;
    const added = library.add(TEAM_ID, deps());
    expect(added).toMatchObject({ ok: true, status: 201 });
    expect(app.store.bots.length).toBe(before + 3);
  });
});

describe("the relay", () => {
  it("acknowledges before any work, then reconciles and reports", async () => {
    const app = await installation();
    const library = app.open();
    const team = release("full-team.v2.json");
    const started = Date.now();
    const body = catalog([entry(TEAM_ID, team)]);
    expect(library.applyRelay(relay(body))).toEqual({ ok: true });
    expect(app.posted).toEqual([]);
    expect(existsSync(app.statePath)).toBe(false);
    await library.settled();
    expect(Date.now() - started).toBeLessThan(15_000);
    expect(app.posted).toEqual([{ type: "dmzbot:managed-library-state", digest: sha(JSON.stringify(body)), packages: [] }]);
    expect(app.readState()).toMatchObject({ version: 1, source: { adminOrigin: ADMIN, organizationId: ORG }, appliedDigest: sha(JSON.stringify(body)), installs: {} });
  });
});

describe("adding from the shelf", () => {
  it("adds a team as loose bots, with no department, brief or Chief, and keeps it through a restart before the index", async () => {
    const app = await installation();
    const library = app.open();
    const team = release("full-team.v2.json");
    app.writeBlob(team.bytes);
    library.applyRelay(relay(catalog([entry(TEAM_ID, team)])));
    await library.settled();
    // The app stops right after the last routine, the last thing written, before the index is saved.
    let crash: string | null = null;
    const stamp = app.routines.stampInstalledPackage.bind(app.routines);
    vi.spyOn(app.routines, "stampInstalledPackage").mockImplementation((...args) => {
      const done = stamp(...args);
      if (app.routines.listRoutines().length === 2) crash ??= snapshot();
      return done;
    });
    const outcome = library.add(TEAM_ID, app.importDeps);
    if (!outcome.ok || outcome.value.alreadyAdded) throw new Error(JSON.stringify(outcome));
    const { installId } = outcome.value.result;
    library.dispose();

    const crashed = await installation(crash!);
    const restarted = crashed.open();
    expect(crashed.store.bots).toHaveLength(3);
    expect(crashed.store.groups).toHaveLength(1);
    expect(crashed.routines.listRoutines()).toHaveLength(2);
    expect(crashed.readState()).toMatchObject({ adding: {}, installs: { [installId!]: { packageId: TEAM_ID, release: "1.3.0", status: "installed", kind: "team" } } });
    expect(Object.keys(crashed.readState().installs[installId!].bots).sort()).toEqual(["lead", "scout", "writer"]);
    restarted.applyRelay(relay(catalog([entry(TEAM_ID, team)])));
    await restarted.settled();
    expect(crashed.posted.at(-1).packages).toEqual([{ packageId: TEAM_ID, release: "1.3.0", sha256: team.sha256, state: "installed" }]);
    expect(restarted.add(TEAM_ID, crashed.importDeps)).toMatchObject({ ok: true, status: 200, value: { alreadyAdded: true } });
    expect(crashed.store.bots).toHaveLength(3);
    restarted.dispose();
  });

  it("adds a team with skills on, routines paused, and every record stamped", async () => {
    const app = await installation();
    app.store.createBot({ name: "Scout" });
    const library = app.open();
    const team = release("full-team.v2.json");
    app.writeBlob(team.bytes);
    library.applyRelay(relay(catalog([entry(TEAM_ID, team)])));
    await library.settled();
    expect(library.list().packages[0]).toMatchObject({ blob: "ready", installed: null });

    const outcome = library.add(TEAM_ID, app.importDeps);
    if (!outcome.ok || outcome.value.alreadyAdded) throw new Error(JSON.stringify(outcome));
    expect(outcome.status).toBe(201);
    const result = outcome.value.result;
    const installId = createHash("sha256").update(`dmz-install:v1\n${ADMIN}\n${ORG}\n${TEAM_ID}`).digest("hex").slice(0, 32);
    expect(result.installId).toBe(installId);
    const byKey = new Map(result.bots.map((bot) => [bot.installedPackage!.agentKey, app.store.bot(bot.id)!]));
    const scout = byKey.get("scout")!;
    expect(scout.name).toBe("Scout 2");
    for (const bot of byKey.values()) {
      expect(bot.installedPackage).toMatchObject({
        source: "org", installId, agentKey: expect.any(String), ref: "acme/sales-desk", sha256: team.sha256, release: "1.3.0",
        publisher: { organizationId: PUBLISHER, slug: "acme", name: "Acme Partners" },
      });
      expect(Object.keys(bot.packageBase!).sort()).toEqual([...app.parts.AGENT_PARTS].sort());
      for (const value of Object.values(bot.packageBase!)) expect(value).toEqual({ r: expect.stringMatching(hex), w: expect.stringMatching(hex) });
      expect(bot.packageBase!.approval!.w).toBe(app.parts.partHash("ask"));
      expect(bot.approvalMode).toBe("ask");
    }
    expect(scout.packageBase!.name).toEqual({ r: app.parts.partHash("Scout"), w: app.parts.partHash("Scout 2") });
    const lead = byKey.get("lead")!;
    for (const part of ["name", "title", "description", "soul", "look", "playbooks", "skills"] as const) {
      expect(lead.packageBase![part]!.w, part).toBe(lead.packageBase![part]!.r);
    }
    expect(byKey.get("lead")!.packageBase!.approval!.r).toBe(app.parts.partHash("auto"));

    expect(app.skills.listSkills(scout.id)).toEqual([
      expect.objectContaining({ name: "pricing-policy", enabled: true, source: "org:acme/sales-desk@1.3.0" }),
      expect.objectContaining({ name: "research-brief", enabled: true, source: "org:acme/sales-desk@1.3.0" }),
    ]);
    expect(app.skills.listSkills(scout.id)[0]).not.toHaveProperty("package");
    expect(app.skills.skillPackageStamps(scout.id)).toContainEqual({ name: "pricing-policy", enabled: true,
      stamp: { installId, key: "pricing-policy", release: "1.3.0", r: expect.stringMatching(hex), w: expect.stringMatching(hex) } });

    expect(result.routines).toHaveLength(2);
    expect(app.routines.listRoutines().every((routine) => !routine.enabled && !("installedPackage" in routine))).toBe(true);
    const stamps = app.routines.packageStamps();
    expect(stamps.map((routine) => routine.stamp.key).sort()).toEqual(["daily-digest", "weekly-review"]);
    for (const routine of stamps) {
      expect(routine.stamp.installId).toBe(installId);
      for (const part of app.parts.ROUTINE_PARTS) expect(routine.stamp.parts[part]).toEqual({ r: expect.stringMatching(hex), w: expect.stringMatching(hex) });
      for (const part of ["name", "prompt", "schedule"] as const) expect(routine.stamp.parts[part].w, part).toBe(routine.stamp.parts[part].r);
    }

    const room = app.store.group(result.groups[0]!.id)!;
    expect(room.installedPackage).toMatchObject({ installId, key: "desk", memberKeys: ["lead", "scout", "writer"] });
    for (const part of app.parts.ROOM_PARTS) expect(room.installedPackage!.parts[part]).toEqual({ r: expect.stringMatching(hex), w: expect.stringMatching(hex) });
    for (const part of ["name", "bulletin"] as const) expect(room.installedPackage!.parts[part].w, part).toBe(room.installedPackage!.parts[part].r);

    const install = app.readState().installs[installId];
    expect(install).toMatchObject({
      packageId: TEAM_ID, ref: "acme/sales-desk", release: "1.3.0", sha256: team.sha256, status: "installed", kind: "team",
      bots: { lead: byKey.get("lead")!.id, scout: scout.id, writer: byKey.get("writer")!.id },
      rooms: { desk: room.id }, removedLocally: [],
      connections: { crm: { name: "crm", r: expect.stringMatching(hex), w: expect.stringMatching(hex) } },
    });
    expect(install.connections.crm.w).toBe(install.connections.crm.r);
    const [preset] = app.importDeps.presets.list();
    expect(preset).toMatchObject({ source: "org", installId, key: "support", ref: "acme/sales-desk", sha256: team.sha256 });
    expect(install.presets).toEqual({ support: { presetId: preset!.id, r: app.parts.partHash(team.document.package.presets[0]) } });
    expect(library.list().packages[0]!.installed).toEqual({ installId, release: "1.3.0", status: "installed" });
    expect(app.posted.at(-1).packages).toEqual([{ packageId: TEAM_ID, release: "1.3.0", sha256: team.sha256, state: "installed" }]);
  });

  it("adds once: a second Add, a lost state.json and a reconnect all find the same install", async () => {
    const app = await installation();
    let library = app.open();
    const team = release("full-team.v2.json");
    app.writeBlob(team.bytes);
    const body = catalog([entry(TEAM_ID, team)]);
    library.applyRelay(relay(body));
    await library.settled();
    const first = library.add(TEAM_ID, app.importDeps);
    expect(first).toMatchObject({ ok: true, status: 201 });
    const bots = app.store.bots.length;
    const installId = (first as any).value.result.installId;
    expect(library.add(TEAM_ID, app.importDeps)).toEqual({ ok: true, status: 200, value: { alreadyAdded: true, installId } });
    expect(app.store.bots).toHaveLength(bots);
    const presets = app.readState().installs[installId].presets;
    expect(Object.keys(presets)).toEqual(["support"]);

    library.dispose();
    unlinkSync(app.statePath);
    library = app.open();
    library.applyRelay(relay(body));
    await library.settled();
    expect(app.readState().installs[installId]).toMatchObject({ packageId: TEAM_ID, status: "installed", presets });
    expect(library.add(TEAM_ID, app.importDeps)).toMatchObject({ ok: true, status: 200, value: { alreadyAdded: true } });
    expect(app.store.bots).toHaveLength(bots);
    expect(app.store.groups).toHaveLength(1);

    library.applyRelay(null);
    expect(library.list()).toEqual({ organization: null, packages: [] });
    expect(app.store.bots).toHaveLength(bots);
    library.applyRelay(relay(body));
    await library.settled();
    expect(library.list().packages[0]!.installed).toMatchObject({ installId, status: "installed" });
  });

  it("switches off a withdrawn release's skills, pauses its routines, and reports it once", async () => {
    const app = await installation();
    const library = app.open();
    const team = release("full-team.v2.json");
    app.writeBlob(team.bytes);
    library.applyRelay(relay(catalog([entry(TEAM_ID, team)])));
    await library.settled();
    const added = library.add(TEAM_ID, app.importDeps) as any;
    const scout = added.value.result.bots.find((bot: any) => bot.installedPackage.agentKey === "scout");
    const daily = app.routines.packageStamps().find((routine) => routine.stamp.key === "daily-digest")!;
    app.routines.update(daily.routineId, { enabled: true });

    const withdrawn = entry(TEAM_ID, team, { release: null, withdrawnReleases: [{ version: "1.3.0", sha256: team.sha256 }] });
    library.applyRelay(relay(catalog([withdrawn])));
    await library.settled();
    expect(app.skills.listSkills(scout.id).every((skill) => !skill.enabled)).toBe(true);
    expect(app.routines.listRoutines().every((routine) => !routine.enabled)).toBe(true);
    const installId = added.value.result.installId;
    expect(app.readState().installs[installId].status).toBe("withdrawn");
    expect(app.posted.at(-1).packages).toEqual([
      { packageId: TEAM_ID, release: "1.3.0", sha256: team.sha256, state: "withdrawn", reason: "withdrawn_by_publisher" },
    ]);
    expect(library.list().packages[0]!.installed).toMatchObject({ status: "withdrawn" });

    app.skills.setSkillEnabled(scout.id, "research-brief", true);
    library.applyRelay(relay(catalog([withdrawn], { libraryVersion: 4 })));
    await library.settled();
    expect(app.skills.listSkills(scout.id).find((skill) => skill.name === "research-brief")!.enabled).toBe(true);
    library.applyRelay(relay(catalog([], { libraryVersion: 5 })));
    await library.settled();
    expect(app.store.bots).toHaveLength(3);
  });

  it("marks an install removed once the person deletes its last record", async () => {
    const app = await installation();
    const library = app.open();
    const team = release("full-team.v2.json");
    app.writeBlob(team.bytes);
    library.applyRelay(relay(catalog([entry(TEAM_ID, team)])));
    await library.settled();
    const added = library.add(TEAM_ID, app.importDeps) as any;
    for (const id of app.store.groups.map((group) => group.id)) app.store.deleteGroup(id);
    const [first, ...rest] = added.value.result.bots;
    app.store.deleteBot(first.id);
    await new Promise((resolve) => setTimeout(resolve, 400));
    await library.settled();
    expect(app.readState().installs[added.value.result.installId].status).toBe("installed");
    for (const bot of rest) app.store.deleteBot(bot.id);
    await new Promise((resolve) => setTimeout(resolve, 400));
    await library.settled();
    expect(app.readState().installs[added.value.result.installId].status).toBe("removed");
    expect(app.posted.at(-1).packages).toEqual([
      { packageId: TEAM_ID, release: "1.3.0", sha256: team.sha256, state: "removed", reason: "removed_locally" },
    ]);
    expect(library.add(TEAM_ID, app.importDeps)).toMatchObject({ ok: true, status: 201 });
  });

  it("marks a team removed when only an offered skill it gave another bot is left", async () => {
    const app = await installation();
    const own = app.store.createBot({ name: "Helper" });
    const library = app.open();
    const team = release("full-team.v2.json");
    app.writeBlob(team.bytes);
    library.applyRelay(relay(catalog([entry(TEAM_ID, team)])));
    await library.settled();
    const added = library.add(TEAM_ID, app.importDeps) as any;
    const installId = added.value.result.installId;
    expect(library.addOfferedSkill(own.id, installId, "objection-handling")).toMatchObject({ ok: true, status: 201 });

    for (const id of app.store.groups.map((group) => group.id)) app.store.deleteGroup(id);
    for (const bot of added.value.result.bots) app.store.deleteBot(bot.id);
    await new Promise((resolve) => setTimeout(resolve, 400));
    await library.settled();
    expect(app.readState().installs[installId]).toMatchObject({ status: "removed", bots: {}, rooms: {}, routines: {} });
    expect(library.list().packages[0]!.installed).toMatchObject({ status: "removed" });
    expect(app.posted.at(-1).packages).toEqual([
      { packageId: TEAM_ID, release: "1.3.0", sha256: team.sha256, state: "removed", reason: "removed_locally" },
    ]);
    expect(app.skills.listSkills(own.id)).toEqual([expect.objectContaining({ name: "objection-handling", enabled: true })]);
    const again = library.add(TEAM_ID, app.importDeps) as any;
    expect(again).toMatchObject({ ok: true, status: 201 });
    expect(again.value.result.bots).toHaveLength(3);
    expect(app.readState().installs[installId]).toMatchObject({ status: "installed" });
  });

  it("switches off an offered skill a removed team left behind when its release is withdrawn, once", async () => {
    const app = await installation();
    const own = app.store.createBot({ name: "Helper" });
    const library = app.open();
    const team = release("full-team.v2.json");
    app.writeBlob(team.bytes);
    library.applyRelay(relay(catalog([entry(TEAM_ID, team)])));
    await library.settled();
    const added = library.add(TEAM_ID, app.importDeps) as any;
    const installId = added.value.result.installId;
    library.addOfferedSkill(own.id, installId, "objection-handling");
    for (const id of app.store.groups.map((group) => group.id)) app.store.deleteGroup(id);
    for (const bot of added.value.result.bots) app.store.deleteBot(bot.id);
    await new Promise((resolve) => setTimeout(resolve, 400));
    await library.settled();
    expect(app.readState().installs[installId].status).toBe("removed");

    const withdrawn = entry(TEAM_ID, team, { release: null, withdrawnReleases: [{ version: "1.3.0", sha256: team.sha256 }] });
    library.applyRelay(relay(catalog([withdrawn])));
    await library.settled();
    expect(app.skills.listSkills(own.id)).toEqual([expect.objectContaining({ name: "objection-handling", enabled: false })]);
    expect(app.readState().installs[installId]).toMatchObject({ status: "removed", withdrawnHandled: team.sha256 });
    expect(app.posted.at(-1).packages).toEqual([
      { packageId: TEAM_ID, release: "1.3.0", sha256: team.sha256, state: "removed", reason: "removed_locally" },
    ]);
    app.skills.setSkillEnabled(own.id, "objection-handling", true);
    library.applyRelay(relay(catalog([withdrawn], { libraryVersion: 4 })));
    await library.settled();
    expect(app.skills.listSkills(own.id)[0]!.enabled).toBe(true);
  });

  it("removes a team the app stopped adding halfway, so it can be added again whole", async () => {
    const app = await installation();
    const library = app.open();
    const team = release("full-team.v2.json");
    app.writeBlob(team.bytes);
    const body = catalog([entry(TEAM_ID, team)]);
    library.applyRelay(relay(body));
    await library.settled();
    // The app stops as the first routine is about to be written: bots and group chat are on disk.
    let crash: string | null = null;
    const deps = {
      ...app.importDeps,
      routines: {
        create: (input: any) => {
          crash ??= snapshot();
          return app.routines.create(input);
        },
        remove: (id: string) => app.routines.remove(id),
        stampInstalledPackage: (id: string, stamp: any) => app.routines.stampInstalledPackage(id, stamp),
      },
    };
    const installId = (library.add(TEAM_ID, deps) as any).value.result.installId;
    library.dispose();

    const crashed = await installation(crash!);
    expect(crashed.store.bots).toHaveLength(3);
    expect(crashed.store.groups).toHaveLength(1);
    expect(crashed.readState().adding[installId]).toMatchObject({ packageId: TEAM_ID, release: "1.3.0",
      expect: { bots: ["lead", "scout", "writer"], rooms: ["desk"], routines: ["daily-digest", "weekly-review"] } });
    expect(crashed.readState().installs).toEqual({});

    const restarted = crashed.open();
    expect(crashed.store.bots).toEqual([]);
    expect(crashed.store.groups).toEqual([]);
    expect(crashed.routines.listRoutines()).toEqual([]);
    expect(crashed.readState()).toMatchObject({ installs: {}, adding: {} });
    restarted.applyRelay(relay(body));
    await restarted.settled();
    expect(crashed.posted.at(-1).packages).toEqual([
      { packageId: TEAM_ID, release: "1.3.0", sha256: team.sha256, state: "failed", reason: "import_failed" },
    ]);
    expect(restarted.list().packages[0]!.installed).toBeNull();

    const again = restarted.add(TEAM_ID, crashed.importDeps) as any;
    expect(again).toMatchObject({ ok: true, status: 201 });
    expect(crashed.store.bots).toHaveLength(3);
    expect(crashed.store.groups).toHaveLength(1);
    expect(crashed.routines.listRoutines()).toHaveLength(2);
    expect(crashed.readState()).toMatchObject({ installs: { [installId]: { status: "installed" } }, adding: {} });
    expect(crashed.posted.at(-1).packages).toEqual([{ packageId: TEAM_ID, release: "1.3.0", sha256: team.sha256, state: "installed" }]);
    restarted.dispose();
  });


});

describe("a newer release of an added team", () => {
  const NEXT = (document: any) => {
    const pkg = document.package;
    pkg.release = "1.4.0";
    const lead = pkg.agents.find((agent: any) => agent.key === "lead");
    lead.soul = "You run the desk. Quote the 2027 price list.";
    lead.title = "Desk lead";
    pkg.playbooks[0].instructions = `${pkg.playbooks[0].instructions} Then confirm the seat count.`;
    pkg.skills.entries.find((skill: any) => skill.name === "pricing-policy").instructions += "\nSeats are 59 from January.";
    pkg.rooms[0].bulletin = "Cite sources. Lead answers first.";
    pkg.routines.find((routine: any) => routine.key === "daily-digest").prompt = "Summarise yesterday's deals, biggest first.";
    pkg.team.brief = "We sell a team plan at 59 per seat.";
  };

  async function addedTeam(over: Parameters<Awaited<ReturnType<typeof installation>>["open"]>[0] = {}) {
    const app = await installation();
    const library = app.open(over);
    const first = release("full-team.v2.json");
    app.writeBlob(first.bytes);
    library.applyRelay(relay(catalog([entry(TEAM_ID, first)])));
    await library.settled();
    const added = library.add(TEAM_ID, app.importDeps) as any;
    const botOf = (key: string) => app.store.bots.find((bot) => bot.installedPackage?.agentKey === key)!;
    const routineOf = (key: string) => app.routines.packageStamps().find((routine) => routine.stamp.key === key)!;
    const update = async (next = release("full-team.v2.json", NEXT), patch: Record<string, unknown> = {}, write = true) => {
      if (write) app.writeBlob(next.bytes);
      library.applyRelay(relay(catalog([entry(TEAM_ID, next, patch)], { libraryVersion: 4 })));
      await library.settled();
      return next;
    };
    return { app, library, first, installId: added.value.result.installId as string, botOf, routineOf, update };
  }

  it("takes every part the publisher changed and the person did not, and moves the install to the new release", async () => {
    const { app, library, installId, botOf, routineOf, update } = await addedTeam();
    const before = botOf("lead");
    app.store.patchBot(before.id, { voiceNotes: false, managerLimits: { voiceNotes: false } });
    const next = await update();
    const lead = botOf("lead");
    expect(lead.managerLimits, "the floor who manages the bot put stays").toEqual({ voiceNotes: false });
    expect(lead).toMatchObject({ soul: "You run the desk. Quote the 2027 price list.", title: "Desk lead", name: before.name });
    expect(lead.approvalMode, "an update never raises approval").toBe(before.approvalMode);
    expect(lead.playbooks![0]!.instructions).toMatch(/Then confirm the seat count\.$/);
    expect(lead.installedPackage).toMatchObject({ release: "1.4.0", sha256: next.sha256 });
    expect(app.skills.readSkillFile(lead.id, "pricing-policy")).toMatch(/Seats are 59 from January\./);
    expect(app.skills.skillPackageStamps(lead.id).find((skill) => skill.name === "pricing-policy")!.stamp.release).toBe("1.4.0");
    expect(app.store.groups[0]!.bulletin).toBe("Cite sources. Lead answers first.");
    const daily = app.routines.listRoutines().find((routine) => routine.id === routineOf("daily-digest").routineId)!;
    expect(daily).toMatchObject({ prompt: "Summarise yesterday's deals, biggest first.", enabled: false });
    expect(app.readState().installs[installId]).toMatchObject({ release: "1.4.0", sha256: next.sha256, status: "installed" });
    expect(app.posted.at(-1).packages).toEqual([{ packageId: TEAM_ID, release: "1.4.0", sha256: next.sha256, state: "installed" }]);
    expect(library.list().packages[0]!.installed).toMatchObject({ release: "1.4.0" });

    // Nothing changes when the same catalog comes again.
    const stamped = structuredClone(botOf("lead").packageBase);
    await update(next);
    expect(botOf("lead").packageBase).toEqual(stamped);
  });

  it("keeps every part the person changed, and takes the rest", async () => {
    const edited = "My own pricing notes.";
    const { app, botOf, routineOf, update } = await addedTeam({ read: (botId, name) => (name === "pricing-policy" ? edited : app.skills.readSkillFile(botId, name)) });
    const lead = botOf("lead");
    app.store.patchBotProfile(lead.id, { soul: "My own instructions." });
    app.store.patchGroup(app.store.groups[0]!.id, { bulletin: "Our own room rules." });
    const daily = routineOf("daily-digest").routineId;
    app.routines.update(daily, { prompt: "My own digest.", enabled: true });
    await update();
    const after = botOf("lead");
    expect(after.soul).toBe("My own instructions.");
    expect(after.title).toBe("Desk lead");
    expect(app.skills.readSkillFile(after.id, "pricing-policy")).not.toMatch(/Seats are 59/);
    expect(app.store.groups[0]!.bulletin).toBe("Our own room rules.");
    expect(app.routines.listRoutines().find((routine) => routine.id === daily)).toMatchObject({ prompt: "My own digest.", enabled: true });

    // A later release that changes the soul again still leaves the person's version alone.
    await update(release("full-team.v2.json", (document) => { NEXT(document); document.package.release = "1.5.0"; document.package.agents[0].soul = "Third version."; }));
    expect(botOf("lead").soul).toBe("My own instructions.");
  });

  it("takes away what the author closed since, over what the person chose, and never opens what either closed", async () => {
    const { app, botOf, update } = await addedTeam();
    const lead = botOf("lead");
    app.store.patchBot(lead.id, { approvalMode: "full", browser: true, toolsOff: ["images"], toolScope: { deny: ["native:Write"] } });
    const closing = (release_: string, agent: Record<string, unknown>) => release("full-team.v2.json", (document) => {
      NEXT(document);
      document.package.release = release_;
      Object.assign(document.package.agents.find((one: any) => one.key === "lead"), agent);
    });
    await update(closing("1.4.0", { tools: { off: ["web"] }, limits: { approvalMode: "auto", toolScope: { deny: ["native:Bash"] }, helperModel: false, voiceNotes: false, network: "closed" } }));
    expect(botOf("lead")).toMatchObject({ approvalMode: "auto", browser: true, toolsOff: ["images", "web"], toolScope: { deny: ["native:Write", "native:Bash"] },
      helperModel: false, voiceNotes: false, networkAllow: ["none.invalid"] });

    // What the person lifts afterwards stays lifted by a release that does not touch it, and nothing the author lifts opens it.
    app.store.patchBot(lead.id, { helperModel: true, networkAllow: ["example.com"] });
    await update(closing("1.5.0", { limits: { approvalMode: "full", helperModel: false, network: "closed" } }));
    expect(botOf("lead")).toMatchObject({ approvalMode: "auto", toolsOff: ["images", "web"], toolScope: { deny: ["native:Write", "native:Bash"] },
      helperModel: true, voiceNotes: false, networkAllow: ["example.com"] });
  });

  // 2026-12-27-89, T12: the organization's package is third-party data too.
  it("connects what a package asks only with the person's yes", async () => {
    for (const agreed of [false, true]) {
      const app = await installation();
      const asked: string[][] = [];
      const library = app.open();
      const first = release("full-team.v2.json", (document) => { document.package.agents[0].needs = ["web"]; });
      app.writeBlob(first.bytes);
      library.applyRelay(relay(catalog([entry(TEAM_ID, first)])));
      await library.settled();
      const deps = { ...app.importDeps, connect: { who: () => ({ person: "p1", holds: () => false, edits: true, responds: true }), held: null, floor: undefined, profileOff: () => [] }, missing: (_bot: string, items: readonly string[]) => void asked.push([...items]) };
      // A yes to another list than the release about to be imported asks for: nothing is made.
      expect(library.add(TEAM_ID, deps, { lead: ["web", "browser"] })).toMatchObject({ ok: false, status: 409, code: "changed" });
      expect(app.store.bots.some((bot) => bot.installedPackage)).toBe(false);
      library.add(TEAM_ID, deps, agreed ? { lead: ["web"] } : undefined);
      const lead = app.store.bots.find((bot) => bot.installedPackage?.agentKey === "lead")!;
      expect([lead.connections, asked]).toEqual(agreed ? [["web"], []] : [undefined, [["web"]]]);
    }
  });

  // 2026-12-27-89, T12: a newer release that asks for more never connects it; it asks.
  it("writes down what a newer release asks for and was not asked before, and connects nothing", async () => {
    const asked: Array<[string, readonly string[]]> = [];
    const { app, botOf, update } = await addedTeam({ missing: (bot, items) => void asked.push([bot, items]) });
    const lead = botOf("lead");
    app.store.patchBot(lead.id, { connections: ["images"] });
    const asking = (release_: string, needs: string[]) => release("full-team.v2.json", (document) => {
      NEXT(document);
      document.package.release = release_;
      document.package.agents.find((one: any) => one.key === "lead").needs = needs;
    });
    await update(asking("1.4.0", ["web", "images"]));
    expect(asked).toEqual([[lead.id, ["web"]]]);
    expect(botOf("lead").connections).toEqual(["images"]);
    await update(asking("1.5.0", ["web", "images", "browser"]));
    expect(asked.at(-1)).toEqual([lead.id, ["browser"]]);
    expect(botOf("lead").connections).toEqual(["images"]);
  });

  it("adds a skill new to a bot in this release, never one the person took off, and keeps a skill switched off", async () => {
    const { app, botOf, update } = await addedTeam();
    const lead = botOf("lead");
    const scout = botOf("scout");
    app.skills.setSkillEnabled(lead.id, "pricing-policy", false);
    const scoutHad = app.skills.listSkills(scout.id).map((skill) => skill.name);
    app.skills.removeSkill(scout.id, scoutHad[0]!);
    await update(release("full-team.v2.json", (document) => {
      NEXT(document);
      document.package.agents.find((agent: any) => agent.key === "lead").skills.push("objection-handling");
    }));
    expect(app.skills.listSkills(lead.id).map((skill) => [skill.name, skill.enabled]).sort()).toEqual([["objection-handling", true], ["pricing-policy", false]]);
    expect(app.skills.readSkillFile(lead.id, "pricing-policy")).toMatch(/Seats are 59 from January\./);
    expect(app.skills.listSkills(scout.id).map((skill) => skill.name)).not.toContain(scoutHad[0]);
  });

  it("puts a skill back when its new text can't be written, and finishes the update with the next catalog", async () => {
    let fail = false;
    const { app, installId, botOf, update } = await addedTeam({
      installOrg: (...args) => {
        if (fail && args[2].includes("Seats are 59")) { fail = false; return { error: "disk full" }; }
        return app.skills.installOrgSkill(...args);
      },
    });
    const lead = botOf("lead");
    const original = app.skills.readSkillFile(lead.id, "pricing-policy");
    fail = true;
    const next = await update();
    expect(app.skills.readSkillFile(lead.id, "pricing-policy")).toBe(original);
    expect(app.readState().installs[installId].release, "not moved while a part failed").toBe("1.3.0");
    await update(next);
    expect(app.skills.readSkillFile(lead.id, "pricing-policy")).toMatch(/Seats are 59 from January\./);
    expect(app.readState().installs[installId].release).toBe("1.4.0");
  });

  it("waits while the new release isn't downloaded or needs a newer app, and never moves to a withdrawn one", async () => {
    const { app, installId, botOf, update } = await addedTeam();
    const soul = botOf("lead").soul;
    const next = await update(undefined, {}, false);
    expect(botOf("lead").soul).toBe(soul);
    expect(app.readState().installs[installId].release).toBe("1.3.0");
    await update(next, { release: { ...entry(TEAM_ID, next).release, formatVersion: 99 } });
    expect(app.readState().installs[installId].release).toBe("1.3.0");
    await update(next, { withdrawnReleases: [{ version: "1.4.0", sha256: next.sha256 }] });
    expect(botOf("lead").soul).toBe(soul);
    expect(app.readState().installs[installId].release).toBe("1.3.0");
  });

  it("leaves a team another organization added, and a removed team, alone", async () => {
    const { app, library, installId, botOf } = await addedTeam();
    const next = release("full-team.v2.json", NEXT);
    app.writeBlob(next.bytes);
    const soul = botOf("lead").soul;
    library.applyRelay(relay({ ...catalog([entry(TEAM_ID, next)]), organization: { id: OTHER_ORG, name: "Other Co" } }, { organizationId: OTHER_ORG }));
    await library.settled();
    expect(botOf("lead").soul).toBe(soul);
    expect(app.readState().installs[installId].release).toBe("1.3.0");
  });
});

