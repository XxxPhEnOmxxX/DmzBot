import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { linkTestDirectory } from "../testing/symlink-capability.ts";
import { createDataCleanup, dataCleanupOn, DATA_CLEANUP_ENV, DATA_CLEANUP_FILE, type DataCleanupDeps } from "./cleanup.ts";
import { createDataEngine } from "./engine.ts";

const made: string[] = [];
afterEach(() => { for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true }); });

const MEMBER = "p_bobbobbobbobbobbobbobb";
const LAYERS = ["scout", `scout--member-${MEMBER}`, "scout--room-r1", "scout--subject-t9", "other", "other--room-r1", "other--room-r2", "other--subject-t8"];

function fixture(over: Partial<DataCleanupDeps> = {}) {
  const sandbox = mkdtempSync(join(tmpdir(), "dmz-data-cleanup-"));
  made.push(sandbox);
  const dataDir = join(sandbox, "data");
  for (const layer of LAYERS) {
    mkdirSync(join(dataDir, "bots", layer), { recursive: true });
    writeFileSync(join(dataDir, "bots", layer, "sheet.json"), "{}");
  }
  const bots = new Set(["scout", "other"]), rooms = new Set(["r1", "r2"]), threads = new Set(["t9", "t8"]);
  const warnings: string[] = [], forgotten: string[] = [], closed: string[] = [];
  const deps: DataCleanupDeps = {
    dataDir,
    env: { [DATA_CLEANUP_ENV]: "on" },
    engine: { withClosed: async (layer, work) => { closed.push(layer); await work(); return true; } },
    sheets: { forget: (layer) => { forgotten.push(layer); } },
    owners: { bot: (id) => bots.has(id), room: (id) => rooms.has(id), subject: (id) => threads.has(id) },
    warn: (line) => { warnings.push(line); },
    ...over,
  };
  const left = () => LAYERS.filter((layer) => existsSync(join(dataDir, "bots", layer)));
  const noted = (): string[] => existsSync(join(dataDir, DATA_CLEANUP_FILE)) ? JSON.parse(readFileSync(join(dataDir, DATA_CLEANUP_FILE), "utf8")).layers : [];
  return { sandbox, dataDir, deps, cleanup: createDataCleanup(deps), bots, rooms, threads, left, noted, warnings, forgotten, closed };
}

describe("the data cleanup switch", () => {
  it("is on unless DMZ_DATA_CLEANUP turns it off; a value nobody knows turns it off too", () => {
    expect(dataCleanupOn({})).toBe(true);
    for (const value of ["", " ", "1", "on", "TRUE", " yes "]) expect(dataCleanupOn({ [DATA_CLEANUP_ENV]: value })).toBe(true);
    for (const value of ["0", "off", "False", " no ", "of", "disabled"]) expect(dataCleanupOn({ [DATA_CLEANUP_ENV]: value })).toBe(false);
  });

  it("removes nothing, notes nothing and resumes nothing while off", async () => {
    const one = fixture({ env: { [DATA_CLEANUP_ENV]: "off" } });
    writeFileSync(join(one.dataDir, DATA_CLEANUP_FILE), JSON.stringify({ version: 1, layers: ["scout--room-r1"] }));
    one.bots.clear(); one.rooms.clear(); one.threads.clear();
    await one.cleanup.botGone("scout");
    await one.cleanup.roomGone("r1");
    await one.cleanup.subjectGone("t9");
    await one.cleanup.resume();
    expect(one.left()).toEqual(LAYERS);
    expect(one.noted()).toEqual(["scout--room-r1"]);
    expect(one.closed).toEqual([]);
    expect(one.forgotten).toEqual([]);
  });
});

describe("what the cleanup removes", () => {
  it("takes a deleted bot's folder and every layer of it, and no other bot's", async () => {
    const one = fixture();
    one.bots.delete("scout");
    await one.cleanup.botGone("scout");
    expect(one.left()).toEqual(["other", "other--room-r1", "other--room-r2", "other--subject-t8"]);
    expect(one.noted()).toEqual([]);
    expect(one.forgotten.sort()).toEqual(LAYERS.filter((layer) => layer.startsWith("scout")).sort());
  });

  it("takes a deleted room's layers of every bot, one that already left included, and nobody's own", async () => {
    const one = fixture();
    one.rooms.delete("r1");
    await one.cleanup.roomGone("r1");
    expect(one.left()).toEqual(LAYERS.filter((layer) => !layer.endsWith("--room-r1")));
  });

  it("takes only a deleted subject conversation's layer", async () => {
    const one = fixture();
    one.threads.delete("t9");
    await one.cleanup.subjectGone("t9");
    expect(one.left()).toEqual(LAYERS.filter((layer) => layer !== "scout--subject-t9"));
  });

  it("removes a link without following it, and nothing through a linked bots folder", async () => {
    const one = fixture();
    const outside = join(one.sandbox, "outside");
    mkdirSync(outside);
    writeFileSync(join(outside, "kept.txt"), "x");
    rmSync(join(one.dataDir, "bots", "scout--room-r1"), { recursive: true });
    linkTestDirectory(outside, join(one.dataDir, "bots", "scout--room-r1"));
    one.rooms.delete("r1");
    await one.cleanup.roomGone("r1");
    expect(existsSync(join(outside, "kept.txt"))).toBe(true);
    expect(() => lstatSync(join(one.dataDir, "bots", "scout--room-r1"))).toThrow();

    const two = fixture();
    const real = join(two.sandbox, "real-bots");
    mkdirSync(join(real, "scout"), { recursive: true });
    rmSync(join(two.dataDir, "bots"), { recursive: true });
    linkTestDirectory(real, join(two.dataDir, "bots"));
    two.bots.delete("scout");
    await two.cleanup.botGone("scout");
    expect(existsSync(join(real, "scout"))).toBe(true);
  });
});

describe("a removal that could not happen", () => {
  it("keeps a database that will not close, notes it, and takes it at the next start", async () => {
    const stuck = fixture({ engine: { withClosed: async () => false } });
    stuck.rooms.delete("r1");
    await stuck.cleanup.roomGone("r1");
    expect(stuck.left()).toEqual(LAYERS);
    expect(stuck.noted().sort()).toEqual(["other--room-r1", "scout--room-r1"]);
    expect(stuck.warnings).not.toEqual([]);

    await createDataCleanup({ ...stuck.deps, engine: { withClosed: async (_layer, work) => { await work(); return true; } } }).resume();
    expect(stuck.left()).toEqual(LAYERS.filter((layer) => !layer.endsWith("--room-r1")));
    expect(stuck.noted()).toEqual([]);
  });

  it("keeps the others going and the note when one removal throws", async () => {
    const one = fixture({ engine: { withClosed: async (layer, work) => { if (layer === "other--room-r1") throw new Error("busy"); await work(); return true; } } });
    one.rooms.delete("r1");
    await one.cleanup.roomGone("r1");
    expect(one.noted()).toEqual(["other--room-r1"]);
    expect(one.left()).not.toContain("scout--room-r1");
  });

  it("never writes a person's key in a warning", async () => {
    const one = fixture({ engine: { withClosed: async () => false } });
    one.bots.delete("scout");
    await one.cleanup.botGone("scout");
    expect(one.warnings.join("\n")).not.toContain(MEMBER);
  });

  it("keeps the data of a stale note whose owner is back, and drops the note", async () => {
    const one = fixture();
    writeFileSync(join(one.dataDir, DATA_CLEANUP_FILE), JSON.stringify({ version: 1, layers: LAYERS }));
    await one.cleanup.resume();
    expect(one.left()).toEqual(LAYERS);
    expect(one.noted()).toEqual([]);
  });

  it("removes a stale note's layer only while its bot, room or subject is still gone", async () => {
    const one = fixture();
    writeFileSync(join(one.dataDir, DATA_CLEANUP_FILE), JSON.stringify({ version: 1, layers: ["scout--room-r1", "other--room-r2", "../outside", "nobody/x"] }));
    one.rooms.delete("r2");
    await one.cleanup.resume();
    expect(one.left()).toEqual(LAYERS.filter((layer) => layer !== "other--room-r2"));
    expect(one.noted()).toEqual([]);
  });

  it("never follows a forged line of the note, and warns without naming it", async () => {
    const one = fixture();
    const outside = join(one.sandbox, "outside");
    mkdirSync(outside, { recursive: true });
    writeFileSync(join(outside, "keep"), "x");
    writeFileSync(join(one.dataDir, DATA_CLEANUP_FILE), JSON.stringify({ version: 1, layers: ["../../outside", "../bots", "/etc", ".", "..", "scout/..", 7, { layer: "scout" }] }));
    one.bots.clear(); one.rooms.clear(); one.threads.clear();
    await one.cleanup.resume();
    expect(one.left()).toEqual(LAYERS);
    expect(existsSync(join(outside, "keep"))).toBe(true);
    expect(one.closed).toEqual([]);
    expect(one.noted()).toEqual([]);
    expect(one.warnings.join("\n")).toMatch(/not a layer/);
    expect(one.warnings.join("\n")).not.toMatch(/outside|etc/);
  });

  it("removes nothing while the note cannot be read, and leaves the file as it is", async () => {
    const one = fixture();
    writeFileSync(join(one.dataDir, DATA_CLEANUP_FILE), "{ not json");
    one.rooms.delete("r1");
    await one.cleanup.resume();
    await one.cleanup.roomGone("r1");
    expect(one.left()).toEqual(LAYERS);
    expect(readFileSync(join(one.dataDir, DATA_CLEANUP_FILE), "utf8")).toBe("{ not json");
    expect(one.warnings).not.toEqual([]);
  });
});

describe("with a real database", () => {
  it("closes an open database before its folder goes", async () => {
    const sandbox = mkdtempSync(join(tmpdir(), "dmz-data-cleanup-db-"));
    made.push(sandbox);
    const engine = createDataEngine({ dataDir: sandbox, botFolder: (id) => join(sandbox, "bots", id) });
    const db = await engine.forBot("scout--room-r1");
    await db.run("CREATE TABLE t AS SELECT 1 AS x", { connection: "bot" });
    const cleanup = createDataCleanup({ dataDir: sandbox, env: { [DATA_CLEANUP_ENV]: "1" }, engine, sheets: { forget: () => {} }, owners: { bot: () => true, room: () => false, subject: () => false } });
    await cleanup.roomGone("r1");
    expect(existsSync(join(sandbox, "bots", "scout--room-r1"))).toBe(false);
    await expect(db.run("SELECT 1", { connection: "bot" })).rejects.toThrow(/deleted/);
    await engine.closeAll();
  });
});
