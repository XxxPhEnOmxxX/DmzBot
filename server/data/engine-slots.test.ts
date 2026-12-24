// Statement slots through the real engine: what waits for one, what never does, and that each comes back.
import { mkdtempSync } from "node:fs";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";

import { MemoryBudget } from "./budget.ts";
import { createDataEngine } from "./engine.ts";
import { DataSlots } from "./slots.ts";
import { DataFailure, type DataEngine } from "./types.ts";

const LIMIT = 256 * 1024 ** 2;
const LONG_QUERY = "SELECT count(*) FROM range(100000000) x, range(100000000) y";
const bot = { connection: "bot" as const };
const panel = { connection: "panel" as const };
const root = mkdtempSync(join(tmpdir(), "dmz-data-slots-"));
const engines: DataEngine[] = [];
let made = 0;

function setup(size: number, instances = 8) {
  const slots = new DataSlots(size, { waitMs: 300 });
  const dir = join(root, String(++made));
  const engine = createDataEngine({
    botFolder: (id) => join(dir, "bots", id), dataDir: join(dir, "data"),
    env: { ...process.env, DMZ_DUCKDB_MEMORY_LIMIT: "256MiB" }, slots, budget: new MemoryBudget(instances * LIMIT, { waitMs: 2_000 }),
  });
  engines.push(engine);
  return { engine, slots };
}

const code = (promise: Promise<unknown>) => promise.then(() => "ran", (error: unknown) => {
  if (!(error instanceof DataFailure)) throw error;
  return error.error.code;
});
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
/** Every slot is free again. */
async function free(slots: DataSlots, size: number) {
  const taken = await Promise.all(Array.from({ length: size }, () => slots.take()));
  taken.forEach((release) => release());
}

/** A long statement holding a slot until `stop`. */
async function long(engine: DataEngine, id: string) {
  const database = await engine.forBot(id);
  await database.run("SELECT 1", bot);
  const abort = new AbortController();
  const running = database.run(LONG_QUERY, { ...bot, signal: abort.signal }).catch(() => undefined);
  await pause(100);
  return { database, stop: async () => { abort.abort(); await running; } };
}

afterAll(async () => {
  if (process.platform === "win32") return;
  await Promise.all(engines.map((engine) => engine.closeAll()));
  await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

describe("statement slots", () => {
  it("queues past them, runs when one frees, and refuses as busy after the wait", async () => {
    const { engine, slots } = setup(1);
    const b = await engine.forBot("b");
    await b.run("SELECT 1", bot);
    const a = await long(engine, "a");
    expect(await code(b.run("SELECT 1", bot))).toBe("engine_busy");
    const queued = b.run("SELECT 2 AS n", bot);
    await a.stop();
    expect((await queued).rows).toEqual([[2]]);
    await free(slots, 1);
  });

  it("does not let the 30 s of a statement run while it waits", async () => {
    const { engine } = setup(1);
    const b = await engine.forBot("b");
    await b.run("SELECT 1", bot);
    const a = await long(engine, "a");
    const queued = b.run("SELECT 2 AS n", { ...bot, timeoutMs: 100 });
    await pause(200);
    await a.stop();
    expect((await queued).rows).toEqual([[2]]);
  });

  it("cancels a queued statement by its signal and by its connection's interrupt", async () => {
    const { engine, slots } = setup(1);
    const b = await engine.forBot("b");
    await b.run("SELECT 1", bot);
    const a = await long(engine, "a");
    const abort = new AbortController();
    const bySignal = code(b.run("SELECT 1", { ...bot, signal: abort.signal }));
    abort.abort();
    expect(await bySignal).toBe("cancelled");
    const byInterrupt = code(b.run("SELECT 1", panel));
    await pause(50);
    b.interrupt("panel");
    expect(await byInterrupt).toBe("cancelled");
    await a.stop();
    await free(slots, 1);
  });

  it("closes a database whose statement is waiting, without waiting for a slot", async () => {
    const { engine } = setup(1);
    const b = await engine.forBot("b");
    await b.run("SELECT 1", bot);
    const a = await long(engine, "a");
    const queued = code(b.run("SELECT 1", bot));
    await pause(50);
    const started = Date.now();
    await b.close();
    expect(Date.now() - started).toBeLessThan(250);
    expect(await queued).toBe("cancelled");
    await a.stop();
  });

  it("closes an idle database for another, temporary tables asked about, while every slot is taken", async () => {
    const { engine } = setup(1, 2);
    const idle = await engine.forBot("idle");
    await idle.run("SELECT 1", bot);
    const a = await long(engine, "a");
    // Its claim evicts `idle`; its statement then waits for the slot `a` holds.
    const next = await engine.forBot("next");
    const started = Date.now();
    expect(await code(next.run("SELECT 1", bot))).toBe("engine_busy");
    // One slot wait of 300 ms. An eviction waiting for a slot would add the budget's 2 s.
    expect(Date.now() - started).toBeLessThan(1_500);
    await a.stop();
  });

  it("gives the slot back after an error, a timeout and a failed load", async () => {
    const { engine, slots } = setup(1);
    const a = await engine.forBot("a");
    expect(await code(a.run("SELECT nope", bot))).toBe("sql_error");
    expect(await code(a.run(LONG_QUERY, { ...bot, timeoutMs: 100 }))).toBe("timeout");
    await expect(a.load({ kind: "folder", roots: [] }, bot, (loader) => loader.run("SELECT nope"))).rejects.toBeInstanceOf(DataFailure);
    await free(slots, 1);
    expect((await a.run("SELECT 1 AS n", bot)).rows).toEqual([[1]]);
  });
});
