// The open databases' memory budget through the real engine and DuckDB.
import { mkdtempSync } from "node:fs";
import { rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type * as DuckDB from "@duckdb/node-api";
import { afterAll, describe, expect, it } from "vitest";

import { MemoryBudget } from "./budget.ts";
import { createDataEngine, instanceSettings, type DataEngineOptions } from "./engine.ts";
import { DataFailure, type DataEngine } from "./types.ts";

const MIB = 1024 ** 2;
const LIMIT = 256 * MIB;
const bot = { connection: "bot" as const };
const panel = { connection: "panel" as const };
const root = mkdtempSync(join(tmpdir(), "dmz-data-budget-"));
const real = createRequire(import.meta.url)("@duckdb/node-api") as typeof DuckDB;
const engines: DataEngine[] = [];
let made = 0;

/** Room for `instances` databases; one idle for no time at all may be closed unless the test says otherwise. */
function setup(instances: number, options: { idleMinMs?: number; binding?: DataEngineOptions["binding"] } = {}) {
  const budget = new MemoryBudget(instances * LIMIT, { idleMinMs: options.idleMinMs ?? 0, waitMs: 300 });
  const dir = join(root, String(++made));
  const engine = createDataEngine({
    botFolder: (id) => join(dir, "bots", id),
    dataDir: join(dir, "data"),
    env: { ...process.env, DMZ_DUCKDB_MEMORY_LIMIT: "256MiB" },
    budget,
    ...(options.binding ? { binding: options.binding } : {}),
  });
  engines.push(engine);
  return { budget, engine };
}

const code = (promise: Promise<unknown>) => promise.then(() => "ran", (error: unknown) => {
  if (!(error instanceof DataFailure)) throw error;
  return error.error.code;
});

/** The real binding with one of its instances' calls replaced. */
function bindingWith(change: (instance: DuckDB.DuckDBInstance) => void, fail?: () => boolean): DataEngineOptions["binding"] {
  return { ...real, DuckDBInstance: { create: async (path: string, settings: Record<string, string>) => {
    if (fail?.()) throw new Error("no instance");
    const instance = await real.DuckDBInstance.create(path, settings);
    change(instance);
    return instance;
  } } } as unknown as DataEngineOptions["binding"];
}

const loadNothing = { kind: "folder" as const, roots: [] };

afterAll(async () => {
  if (process.platform === "win32") return;
  await Promise.all(engines.map((engine) => engine.closeAll()));
  await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

describe("the open databases' budget", () => {
  it("closes an idle database to open another, and reopens it with its tables", async () => {
    const { budget, engine } = setup(2);
    const a = await engine.forBot("a"), b = await engine.forBot("b"), c = await engine.forBot("c");
    await a.run("CREATE TABLE kept AS SELECT 1 AS n", bot);
    await b.run("SELECT 1", bot);
    await c.run("SELECT 1", bot);
    expect(budget.used).toBe(2 * LIMIT);
    expect((await a.run("SELECT n FROM kept", bot)).rows).toEqual([[1]]);
    expect(budget.used).toBe(2 * LIMIT);
  });

  it("opens an eighth layer within the minute while the others are idle and hold nothing temporary", async () => {
    const { budget, engine } = setup(7, { idleMinMs: 60_000 });
    for (let i = 1; i <= 8; i++) expect((await (await engine.forBot(`layer${i}`)).run("SELECT 1", bot)).rows).toEqual([[1]]);
    expect(budget.used).toBe(7 * LIMIT);
  });

  it("keeps a bot's CREATE TEMP between two calls while other layers need room", async () => {
    const { engine } = setup(2, { idleMinMs: 60_000 });
    const a = await engine.forBot("a");
    await a.run("CREATE TEMP TABLE mine AS SELECT 7 AS n", bot);
    for (const id of ["b", "c", "d"]) await (await engine.forBot(id)).run("SELECT 1", bot);
    expect((await a.run("SELECT n FROM mine", bot)).rows).toEqual([[7]]);
  });

  it("protects a temporary view and one on the panel's connection, and asking does not renew the minute", async () => {
    const { engine } = setup(2, { idleMinMs: 800 });
    const a = await engine.forBot("a"), b = await engine.forBot("b"), c = await engine.forBot("c");
    await a.run("CREATE TEMP VIEW v AS SELECT 1 AS n", bot);
    await b.run("CREATE TEMP SEQUENCE s", panel);
    const used = Date.now();
    await new Promise((resolve) => setTimeout(resolve, 250));
    expect(await code(c.run("SELECT 1", bot))).toBe("engine_busy");
    await new Promise((resolve) => setTimeout(resolve, Math.max(0, used + 850 - Date.now())));
    expect((await c.run("SELECT 1", bot)).rows).toEqual([[1]]);
  });

  it("refuses rather than drop the temporary tables of databases used just now", async () => {
    const { budget, engine } = setup(2, { idleMinMs: 60_000 });
    const a = await engine.forBot("a"), b = await engine.forBot("b"), c = await engine.forBot("c");
    await a.run("CREATE TEMP TABLE mine AS SELECT 7 AS n", bot);
    await b.run("CREATE TEMP TABLE mine AS SELECT 8 AS n", bot);
    expect(await code(c.run("SELECT 1", bot))).toBe("engine_busy");
    expect((await a.run("SELECT n FROM mine", bot)).rows).toEqual([[7]]);
    expect(budget.used).toBe(2 * LIMIT);
  });

  it("refuses while every database is in use, and serves them all the same", async () => {
    const { budget, engine } = setup(2);
    const a = await engine.forBot("a"), b = await engine.forBot("b"), c = await engine.forBot("c");
    const abort = new AbortController();
    const long = "SELECT count(*) FROM range(100000000) x, range(100000000) y";
    const busy = [a, b].map((db) => db.run(long, { ...bot, signal: abort.signal }).catch(() => undefined));
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(await code(c.run("SELECT 1", bot))).toBe("engine_busy");
    abort.abort();
    await Promise.all(busy);
    expect((await a.run("SELECT 1", bot)).rows).toEqual([[1]]);
    expect((await c.run("SELECT 1", bot)).rows).toEqual([[1]]);
    expect(budget.used).toBe(2 * LIMIT);
  });

  it("counts a load's own instance, and gives it back when the load ends or fails", async () => {
    const { budget, engine } = setup(3, { idleMinMs: 60_000 });
    const a = await engine.forBot("a"), b = await engine.forBot("b");
    await a.run("SELECT 1", bot);
    const temporary = "CREATE TEMP TABLE mine AS SELECT 1 AS n";
    const seen = await a.load(loadNothing, bot, async () => budget.used);
    expect(seen).toBe(2 * LIMIT);
    expect(budget.used).toBe(LIMIT);
    await expect(a.load(loadNothing, bot, async () => { throw new Error("bad file"); })).rejects.toThrow("bad file");
    expect(budget.used).toBe(LIMIT);
    await b.run(temporary, bot);
    await (await engine.forBot("c")).run(temporary, bot);
    expect(await code(a.load(loadNothing, bot, async () => "loaded"))).toBe("engine_busy");
    expect(budget.used).toBe(3 * LIMIT);
  });

  it("closes an idle database so a load fits", async () => {
    const { budget, engine } = setup(2);
    await (await engine.forBot("a")).run("SELECT 1", bot);
    const b = await engine.forBot("b");
    await b.run("SELECT 1", bot);
    expect(await b.load(loadNothing, bot, async () => "loaded")).toBe("loaded");
    expect(budget.used).toBe(LIMIT);
  });

  it("goes on counting a database that did not close", async () => {
    let refuse = true;
    const binding = bindingWith((instance) => {
      const close = instance.closeSync.bind(instance);
      instance.closeSync = () => { if (refuse) throw new Error("held"); close(); };
    });
    const { budget, engine } = setup(2, { binding });
    const a = await engine.forBot("a");
    await a.run("SELECT 1", bot);
    await a.close();
    expect(budget.used).toBe(LIMIT);
    refuse = false;
    await a.close();
    expect(budget.used).toBe(0);
  });

  it("gives the memory back when a database does not open", async () => {
    let fail = true;
    const { budget, engine } = setup(2, { binding: bindingWith(() => {}, () => fail) });
    const a = await engine.forBot("a");
    await expect(a.run("SELECT 1", bot)).rejects.toThrow("no instance");
    expect(budget.used).toBe(0);
    fail = false;
    await a.run("SELECT 1", bot);
    fail = true;
    await expect(a.load(loadNothing, bot, async () => "loaded")).rejects.toThrow("no instance");
    expect(budget.used).toBe(LIMIT);
  });

  it("gives everything back when the engine closes", async () => {
    const { budget, engine } = setup(3);
    for (const id of ["a", "b"]) await (await engine.forBot(id)).run("SELECT 1", bot);
    await engine.closeAll();
    expect(budget.used).toBe(0);
  });

  it("keeps an instance to a quarter of the budget, unless the operator set the limit", () => {
    const on = (gib: number, env: NodeJS.ProcessEnv = {}) => instanceSettings("/b", "/d", "v1", env, { cpus: 4, memoryBytes: gib * 1024 ** 3 }).memory_limit;
    expect(on(4)).toBe("512MiB");
    expect(on(8)).toBe("1024MiB");
    expect(on(32)).toBe("2048MiB");
    expect(on(2)).toBe("192MiB");
    expect(on(8, { DMZ_DUCKDB_TOTAL_MEMORY_FRACTION: "0.25" })).toBe("512MiB");
    expect(on(8, { DMZ_DUCKDB_TOTAL_MEMORY_FRACTION: "0.01" })).toBe("192MiB");
    expect(on(8, { DMZ_DUCKDB_MEMORY_LIMIT: "3GB" })).toBe("3GB");
  });
});
